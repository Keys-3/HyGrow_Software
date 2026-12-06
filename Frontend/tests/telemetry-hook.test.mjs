import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as telemetry from '../src/utils/telemetry.ts';
import * as sensorSets from '../src/utils/sensorSets.ts';
const require=createRequire(import.meta.url);
const ts=require('typescript');
const source=fs.readFileSync(new URL('../src/hooks/useSensorData.ts',import.meta.url),'utf8');
const serviceSource=fs.readFileSync(new URL('../src/services/localIotService.ts',import.meta.url),'utf8');
const assignmentsSource=fs.readFileSync(new URL('../src/utils/deviceAssignment.ts',import.meta.url),'utf8');
const transpile=text=>ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const code=transpile(source),serviceCode=transpile(serviceSource),assignmentsCode=transpile(assignmentsSource);
const sample=(extra={})=>({schemaVersion:1,deviceId:'grow-01',hardwareId:'esp32-aabb',bootId:'boot-a',sampleSequence:1,sampledUptimeMs:2000,sampleAgeMs:20,readIntervalMs:2000,temp_c:24,humidity:60,ph_val:6,tds_ppm:950,wl_percent:0,lux:null,vpd_kpa:1,water_temp_c:22,sensorStatus:Object.fromEntries(['dht','ph','tds','water_level','light','water_temp'].map(key=>[key,{enabled:true,simulated:false,state:'healthy'}])),tds_comp_using_fake_water_temp:false,...extra});
const flush=async()=>{for(let i=0;i<15;i++) await Promise.resolve();};
function harness({deviceId='grow-01',localUrl='',hardwareId=localUrl ? 'esp32-aabb' : '',mode='auto',platform='ios',protocol,managed,assigned=true,
  browserSupported = false, binding, devices = managed ? [managed] : [],
  startSet, activeDeviceId = managed?.deviceId, coolify = false, getLanKey = async () => managed ? 'a'.repeat(64) : null,
  readOwned = async () => sample(), readWeb = async () => ({ status: sample() }),
  getLatest = async () => ({ latest: null }), fetcher=async()=>({ok:true,json:async()=>sample()})}={}) {
  let now=100000,id=0,snapshot,appListener,authListener;
  const timers=new Map(),effects=[],paths=[],cloudSubscriptions=[],requests=[];
  const backendRequests = [], ownedRequests = [], webRequests = [];
  let store={sensorData:null,isDeviceOnline:false,user:{id:'owner'},connectionMode:mode,cloudFallback:false,localDevice:binding ?? (localUrl ? { deviceId, hardwareId, ip: platform === 'ios' ? localUrl.replace('192.168.0.42', 'grow-01.local') : localUrl } : null),deviceIds:assigned ? { owner: deviceId } : {}};
  const settingsListeners = new Set();
  const settingsListener = () => settingsListeners.forEach(fn => fn());
  const storeApi={subscribe:fn=>{settingsListeners.add(fn);return()=>settingsListeners.delete(fn);},getState:()=>({...store,
    fallbackToCloud: () => { if (!store.cloudFallback) { store.cloudFallback = true; settingsListener(); } },
    updateSensorData:data=>{store.sensorData=data;},clearSensorData:()=>{store.sensorData=null;store.isDeviceOnline=false;},setDeviceOnline:online=>{store.isDeviceOnline=online;}})};
  const modules={
    react:{useSyncExternalStore:(_subscribe,get)=>{snapshot=get;return get();},useEffect:fn=>effects.push(fn())},
    'firebase/firestore':{doc:(_db,...path)=>{paths.push(path);return path;},onSnapshot:(path,_options,success,error)=>{const subscription={path,success,error,closed:false};cloudSubscriptions.push(subscription);return()=>{subscription.closed=true;};}},
    'firebase/auth':{onAuthStateChanged:(_auth,callback)=>{authListener=callback;return()=>{};}},
    'react-native':{Platform:{OS:platform},AppState:{currentState:'active',addEventListener:(_event,callback)=>{appListener=callback;return{remove(){}};}}},
    '../../firebase':{auth:{currentUser:{uid:'owner'}},db:{}},
    '../store/useAppStore':{default:storeApi,__esModule:true},
    '../store/deviceDirectory':{
      parseManagedSetId: value => value?.startsWith('device:') ? value.slice(7) : undefined,
      useDeviceDirectory:{getState:()=>({uid:'owner',activeDeviceId,devices}),subscribe:()=>()=>{}},
    },
    '../services/deviceTransport': {
      loadDeviceKey: getLanKey,
      readOwnedStatus: (...args) => { ownedRequests.push(args); return readOwned(...args); },
    },
    '../services/ownedLocalWeb': {
      browserLanError: () => browserSupported ? null : 'Local network access unavailable.',
      discoverOwnedLanStatus: (...args) => { webRequests.push(args); return readWeb(...args); },
    },
    '../services/coolifyAccount': { usesCoolifyAccounts: coolify, getCoolifySessionUid: () => store.user?.id },
    '../services/ownedDevices': {
      fetchOwnedDeviceLatest: (id, signal, includeRecent) => { backendRequests.push({ id, signal, includeRecent }); return getLatest(id, signal, includeRecent); },
    },
    '../utils/telemetry':telemetry,
    './telemetry.ts':telemetry,
    './sensorSets.ts':sensorSets,
  };
  class Clock extends Date { constructor(...args){super(...(args.length?args:[now]));} static now(){return now;} }
  const setTimer=(fn,delay,repeat=false)=>{const key=++id;timers.set(key,{fn,at:now+delay,delay,repeat});return key;};
  function run(script) {
    const module={exports:{}};
    vm.runInNewContext(script,{module,exports:module.exports,require:name=>{if(!(name in modules))throw new Error(`Unexpected import ${name}`);return modules[name];},Date:Clock,URL,AbortController,location:{protocol},fetch:(url,options)=>{requests.push({url,options});return fetcher(url,options);},setTimeout:(fn,delay)=>setTimer(fn,delay),clearTimeout:key=>timers.delete(key),setInterval:(fn,delay)=>setTimer(fn,delay,true),clearInterval:key=>timers.delete(key),console});
    return module.exports;
  }
  const service=modules['../services/localIotService']=run(serviceCode);
  const assignments=modules['../utils/deviceAssignment']=run(assignmentsCode);
  const hook=run(code);
  const mount=(setId)=>hook.default(setId);mount(startSet);
  return {resolve: assignments.resolveSensorDeviceId,service,backendRequests,ownedRequests,webRequests,
    configureLegacySets: () => {
      store.sensorSets = [
        { id: 'set-main', deviceId: 'esp32-farm-01' },
        { id: 'set-nursery', deviceId: 'esp32-farm-03' },
      ];
      store.activeSensorSetId = 'set-nursery';
      settingsListener();
    },
    configureSets: (activeSensorSetId) => {
      store.activeSensorSetId = activeSensorSetId;
      store.deviceIdsBySet = { owner: { 'set-main': 'methi-esp', 'set-dwc': 'basil-esp' } };
      settingsListener();
    },
    selectDevice:(id,uid="owner")=>{store.deviceIds={...store.deviceIds,[uid]:id};settingsListener();},snapshot:()=>snapshot(),mount,paths,cloudSubscriptions,requests,store,
    emit:(raw,metadata={hasPendingWrites:false,fromCache:false})=>cloudSubscriptions.findLast(sub=>!sub.closed)?.success({exists:()=>raw!==null,data:()=>raw,metadata}),
    auth:uid=>{const user=uid?{uid}:null;modules['../../firebase'].auth.currentUser=user;authListener(user);},app:next=>appListener(next),
    setMode: next=>{store.connectionMode=next;store.cloudFallback=false;settingsListener();},
    async advance(ms){const until=now+ms;while(true){const entry=[...timers].filter(([,timer])=>timer.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];if(!entry)break;const[key,timer]=entry;now=timer.at;if(timer.repeat)timer.at+=timer.delay;else timers.delete(key);timer.fn();await flush();}now=until;await flush();},
    unmount:()=>effects.pop()?.(),close:()=>{while(effects.length)effects.pop()?.();},
  };
}

test('cloud charts start with archived readings and keep the newest live sample only once', async () => {
  const h = harness({
    mode: 'cloud', coolify: true, startSet: 'device:grow-01',
    managed: { deviceId: 'grow-01', hardwareId: 'esp32-aabb', ownershipEpoch: 3 },
    getLatest: async (_id, _signal, includeRecent) => ({
      latest: sample({ sampleSequence: 3, sampledUptimeMs: 6000, lastUpdated: new Date(100000), owner_uid: 'owner', ownershipEpoch: 3 }),
      serverTimeMs: 100000,
      ...(includeRecent && { recent: [
        { capturedAt: 96000, status: sample({ sampleSequence: 1, temp_c: 20 }) },
        { capturedAt: 97000, status: sample({ sampleSequence: 2, bootId: 'old-boot' }) },
        { capturedAt: 98000, status: sample({ sampleSequence: 2, sampledUptimeMs: 4000, temp_c: 0 }) },
      ] }),
    }),
  });
  await flush();
  assert.deepEqual(Array.from(h.snapshot().history, point => point.temperature), [20, 0, 24]);
  assert.equal(h.snapshot().history[0].lastSensorTimestamp, new Date(96000).toISOString());
  await h.advance(5000);
  assert.equal(h.backendRequests.filter(request => request.includeRecent).length, 1);
  assert.equal(h.snapshot().history.length, 3);
  h.close();
});

test('the retired board ID resolves to the current Firebase document', () => {
  const deviceUid = 'JjPBqTxqgGdhSRmquUBLUhOWg4E2';
  const h = harness({ deviceId: 'ESP32S3_001' });
  assert.deepEqual(h.paths.at(-1), ['devices', deviceUid]);
  assert.equal(h.resolve({ user: { id: 'owner' }, deviceIdsBySet: { owner: { 'set-two': 'ESP32S3_001' } } }, 'owner', 'set-two'), deviceUid);
  h.emit({
    lastUpdated: { toMillis: () => 100000 },
    device: { hardwareId: 'esp32-aabb' },
    sample: { bootId: 'boot-a', sequence: 1, sampledUptimeMs: 2000, ageMs: 20, readIntervalMs: 2000 },
    sensors: { ph: { value: 6.1, enabled: true, state: 'healthy' } },
  });
  assert.equal(h.snapshot().current.deviceId, deviceUid);
  assert.equal(h.snapshot().current.ph, 6.1);
});

test('hosted web uses Cloud even if a previous installation saved Direct mode', async () => {
  const h = harness({ platform: 'web', protocol: 'https:', mode: 'local', localUrl: 'http://192.168.0.42/status' });
  h.emit(sample({ lastUpdated: new Date(100000) }));
  await flush();
  assert.equal(h.requests.length, 0);
  assert.equal(h.snapshot().source, 'cloud');
  h.close();
});

test('managed web Direct discovers boards without a saved address and scopes legacy addresses to the matching epoch', async () => {
  const managed = { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' };
  const binding = { deviceId: 'grow-01', ownershipEpoch: 3, ip: '192.168.0.42', isReachable: true };
  const options = { managed, binding, mode: 'local', platform: 'web', protocol: 'https:',
    browserSupported: true, startSet: 'device:grow-01' };
  const h = harness(options);
  await flush();
  assert.equal(h.webRequests[0][0], managed);
  assert.equal(h.webRequests[0][1], 'a'.repeat(64));
  assert.equal(h.webRequests[0][3].previousAddress, '192.168.0.42');
  assert.equal(h.snapshot().source, 'local');
  h.close();

  const stale = harness({ ...options, binding: { ...binding, ownershipEpoch: 2 } });
  await flush();
  assert.equal(stale.webRequests[0][3].previousAddress, undefined);
  assert.equal(stale.snapshot().source, 'local');
  stale.close();
});

test('switching managed web streams reads the new board while a delayed old board is in flight', async () => {
  const left = { deviceId: 'esp32-123456781111', ownershipEpoch: 3 };
  const right = { deviceId: 'esp32-123456782222', ownershipEpoch: 5 };
  let finishLeft;
  const oldReading = new Promise(resolve => { finishLeft = resolve; });
  const h = harness({ managed: left, devices: [left, right], mode: 'auto', platform: 'web', protocol: 'https:',
    browserSupported: true, startSet: `device:${left.deviceId}`, readWeb: board => board === left ? oldReading
      : Promise.resolve({ status: sample({ deviceId: right.deviceId, temp_c: 31 }) }),
  });
  await flush();
  h.unmount();
  h.mount(`device:${right.deviceId}`);
  await flush();
  finishLeft({ status: sample({ deviceId: left.deviceId, temp_c: 12 }) });
  await flush();
  assert.deepEqual(h.webRequests.map(([board]) => board.deviceId), [left.deviceId, right.deviceId]);
  assert.equal(h.snapshot().current.deviceId, right.deviceId);
  assert.equal(h.snapshot().current.temperature, 31);
  h.close();
});

test('a paired native device loads Direct telemetry by ownership without a manually entered IP', async () => {
  const h = harness({ managed: { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' } });
  h.mount('device:grow-01');
  await flush();
  assert.equal(h.snapshot().source, 'local');
  assert.equal(h.snapshot().current.deviceId, 'grow-01');
  assert.equal(h.requests.length, 0);
  h.close();
});

test('paired Android Direct keeps saved readings on LAN loss and resumes on the next two-second retry', async () => {
  let online = true;
  let reading = sample();
  const h = harness({
    coolify: true, platform: 'android', mode: 'local', startSet: 'device:grow-01',
    managed: { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' },
    readOwned: async () => {
      if (!online) throw new Error('Board is unreachable on this Wi-Fi.');
      return reading;
    },
  });
  await flush();
  assert.deepEqual(h.ownedRequests, [['grow-01', 3, 'a'.repeat(64)]]);
  assert.equal(h.snapshot().source, 'local');
  assert.equal(h.snapshot().stale, false);
  online = false;
  await h.advance(8_000);
  assert.equal(h.snapshot().localAvailable, false);
  assert.equal(h.snapshot().stale, true);
  assert.equal(h.snapshot().current.source, 'local');
  assert.match(h.snapshot().error, /unreachable on this Wi-Fi/);
  reading = sample({ bootId: 'boot-b', temp_c: 28 });
  online = true;
  await h.advance(1_999);
  assert.equal(h.snapshot().stale, true);
  await h.advance(1);
  assert.equal(h.snapshot().localAvailable, true);
  assert.equal(h.snapshot().stale, false);
  assert.equal(h.snapshot().error, null);
  assert.equal(h.snapshot().current.temperature, 28);
  assert.deepEqual(h.backendRequests, []);
  assert.deepEqual(h.cloudSubscriptions, []);
  h.close();
});

test('an unreachable paired board switches Direct to Cloud for the mobile session', async () => {
  const managed = { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' };
  let onLan = false;
  const h = harness({ coolify: true, platform: 'ios', mode: 'local', startSet: 'device:grow-01', managed,
    readOwned: async () => {
      if (!onLan) throw Object.assign(new Error('Board is on another Wi-Fi network.'), { code: 'device_not_found' });
      return sample();
    },
    getLatest: async () => ({ latest: sample({
      owner_uid: 'owner', ownershipEpoch: 3, lastUpdated: new Date(100_000).toISOString(),
    }) }),
  });
  await flush();
  assert.equal(h.store.connectionMode, 'local');
  assert.equal(h.store.cloudFallback, true);
  assert.equal(h.snapshot().source, 'cloud');

  onLan = true;
  h.app('background');
  h.app('active');
  await h.advance(10_000);
  assert.equal(h.snapshot().source, 'cloud');
  assert.equal(h.ownedRequests.length, 1);

  h.setMode('local');
  await flush();
  assert.equal(h.store.cloudFallback, false);
  assert.equal(h.snapshot().source, 'local');
  h.close();
});

test('selected Coolify board recovers from stale readings on the next two-second foreground poll', async () => {
  const managed = { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' };
  const cloudSample = (timestamp, extra = {}) => sample({
    owner_uid: 'owner', ownershipEpoch: 3, lastUpdated: new Date(timestamp).toISOString(), ...extra,
  });
  let latest = cloudSample(100_000);
  const h = harness({ coolify: true, mode: 'cloud', startSet: 'device:grow-01', managed, getLatest: async () => ({ latest }) });
  await flush();
  assert.equal(h.snapshot().cloudAvailable, true);

  await h.advance(30_000);
  assert.equal(h.snapshot().cloudAvailable, false);
  assert.equal(h.snapshot().stale, true);
  await h.advance(1_999);
  assert.equal(h.snapshot().stale, true);
  latest = cloudSample(131_999, { bootId: 'boot-b', temp_c: 29 });
  await h.advance(1);
  assert.equal(h.snapshot().cloudAvailable, true);
  assert.equal(h.snapshot().stale, false);
  assert.equal(h.snapshot().current.temperature, 29);
  assert.deepEqual(h.ownedRequests, []);

  h.app('background');
  const requestCount = h.backendRequests.length;
  await h.advance(8_000);
  assert.equal(h.backendRequests.length, requestCount);
  h.app('active');
  await flush();
  assert.equal(h.backendRequests.length, requestCount + 1);
  h.close();
});

test('a remote browser uses the server clock for fresh and stale paired readings', async () => {
  const managed = { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' };
  for (const serverTimeMs of [100_000 - 70_000, 100_000 + 70_000]) {
    const latest = sample({
      owner_uid: 'owner', ownershipEpoch: 3, lastUpdated: new Date(serverTimeMs - 3_000).toISOString(),
    });
    const h = harness({ platform: 'web', protocol: 'https:', coolify: true, mode: 'cloud',
      startSet: 'device:grow-01', managed, getLatest: async () => ({ latest, serverTimeMs }),
    });
    await flush();
    assert.equal(h.snapshot().cloudAvailable, true);
    assert.equal(h.snapshot().current.temperature, 24);
    assert.equal(h.snapshot().current.lastSensorTimestamp, new Date(serverTimeMs - 3_020).toISOString());
    h.app('background');
    await h.advance(27_000);
    assert.equal(h.snapshot().stale, true);
    h.close();
  }
});

test('nonselected Coolify boards keep the normal poll cadence while stale', async () => {
  const managed = { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' };
  const h = harness({ coolify: true, mode: 'cloud', startSet: 'device:grow-01', managed, activeDeviceId: 'grow-02' });
  await flush();
  await h.advance(4_999);
  assert.equal(h.backendRequests.length, 1);
  await h.advance(1);
  assert.equal(h.backendRequests.length, 2);
  h.close();
});

test('switching a paired iPhone from Cloud to Direct cancels the Cloud request and rejects a late sample', async () => {
  const managed = { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' };
  let resolveCloud;
  const lateCloud = new Promise(resolve => { resolveCloud = resolve; });
  let cloudReads = 0;
  const h = harness({ coolify: true, mode: 'cloud', startSet: 'device:grow-01', managed,
    getLatest: () => ++cloudReads === 1 ? lateCloud : Promise.resolve({ latest: sample({
      owner_uid: 'owner', ownershipEpoch: 3, lastUpdated: new Date(120000), sampleSequence: 2, sampledUptimeMs: 4000, temp_c: 26,
    }) }),
  });
  assert.equal(h.ownedRequests.length, 0);
  assert.equal(h.backendRequests.length, 1);
  h.setMode('local');
  assert.equal(h.snapshot().switchingTo, 'local');
  assert.equal(h.backendRequests[0].signal.aborted, true);
  resolveCloud({ latest: sample({ owner_uid: 'owner', ownershipEpoch: 3, temp_c: 99 }) });
  await h.advance(20_000);
  assert.equal(h.backendRequests.length, 1);
  assert.equal(h.snapshot().source, 'local');
  assert.equal(h.snapshot().switchingTo, null);
  assert.equal(h.snapshot().current.temperature, 24);
  assert.equal(h.snapshot().history.every(item => item.source === 'local'), true);
  h.setMode('cloud');
  assert.equal(h.snapshot().switchingTo, 'cloud');
  await flush();
  assert.equal(h.snapshot().source, 'cloud');
  assert.equal(h.snapshot().switchingTo, null);
  assert.equal(h.snapshot().current.temperature, 26);
  h.close();
});

test('rapid Android mode changes start a new Direct read and ignore the previous one', async () => {
  let resolveOldDirect;
  const oldDirect = new Promise(resolve => { resolveOldDirect = resolve; });
  let directReads = 0;
  const h = harness({
    coolify: true, platform: 'android', mode: 'cloud', startSet: 'device:grow-01',
    managed: { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' },
    readOwned: async () => ++directReads === 1 ? oldDirect : sample({ temp_c: 23 }),
    getLatest: async () => ({ latest: sample({ lastUpdated: new Date(100000), owner_uid: 'owner', ownershipEpoch: 3 }) }),
  });
  await flush();
  h.setMode('local');
  await flush();
  assert.equal(h.snapshot().switchingTo, 'local');
  h.setMode('cloud');
  await flush();
  h.setMode('local');
  await flush();
  assert.equal(directReads, 2);
  assert.equal(h.snapshot().current.temperature, 23);
  assert.equal(h.snapshot().switchingTo, null);
  resolveOldDirect(sample({ temp_c: 99 }));
  await flush();
  assert.equal(h.snapshot().current.temperature, 23);
  h.close();
});

test('a transport handoff retains chart samples and waits for a fresh reading from the selected source', async () => {
  const managed = { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' };
  let latest = null;
  let directSequence = 5;
  const h = harness({
    coolify: true, mode: 'local', startSet: 'device:grow-01', managed,
    readOwned: async () => sample({ sampleSequence: directSequence, sampledUptimeMs: directSequence * 2000 }),
    getLatest: async () => ({ latest }),
  });
  await flush();
  h.setMode('cloud');
  await flush();
  assert.equal(h.snapshot().switchingTo, 'cloud');
  assert.equal(h.snapshot().current, null);
  assert.deepEqual(Array.from(h.snapshot().history, point => point.sampleSequence), [5]);

  latest = sample({ owner_uid: 'owner', ownershipEpoch: 3, lastUpdated: new Date(102000), sampleSequence: 6, sampledUptimeMs: 12000 });
  await h.advance(2000);
  assert.equal(h.snapshot().switchingTo, null);
  assert.equal(h.snapshot().source, 'cloud');
  assert.deepEqual(Array.from(h.snapshot().history, point => point.source), ['local', 'cloud']);

  h.setMode('local');
  await flush();
  assert.equal(h.snapshot().switchingTo, 'local');
  assert.equal(h.snapshot().stale, true);
  assert.deepEqual(Array.from(h.snapshot().history, point => point.sampleSequence), [5, 6]);
  directSequence = 7;
  await h.advance(2000);
  assert.equal(h.snapshot().source, 'local');
  assert.equal(h.snapshot().switchingTo, null);
  assert.deepEqual(Array.from(h.snapshot().history, point => point.sampleSequence), [5, 6, 7]);
  h.close();
});

test('a failed Direct change ends the switching indicator and leaves the selected source offline', async () => {
  const h = harness({
    coolify: true, platform: 'android', mode: 'cloud', startSet: 'device:grow-01',
    managed: { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' },
    readOwned: async () => { throw new Error('Could not find the board'); },
  });
  await flush();
  h.setMode('local');
  assert.equal(h.snapshot().switchingTo, 'local');
  await flush();
  assert.equal(h.snapshot().switchingTo, null);
  assert.equal(h.snapshot().source, null);
  assert.match(h.snapshot().localError, /Could not find the board/);
  h.close();
});

test('paired Direct with no local key reports unavailable without starting Cloud', async () => {
  const h = harness({ coolify: true, mode: 'local', startSet: 'device:grow-01',
    managed: { deviceId: 'grow-01', ownershipEpoch: 3, hardwareId: 'esp32-aabb' }, getLanKey: async () => null });
  await flush();
  assert.equal(h.snapshot().current, null);
  assert.equal(h.snapshot().stale, true);
  assert.match(h.snapshot().error, /once to enable direct readings/);
  assert.deepEqual(h.backendRequests, []);
  assert.deepEqual(h.ownedRequests, []);
  h.close();
});

test('a paired dashboard in Direct mode shows cached Cloud readings without treating them as live', async () => {
  const source = fs.readFileSync(new URL('../src/hooks/useEffectiveSensorData.ts', import.meta.url), 'utf8');
  const cloud = telemetry.normalizeTelemetry(sample(), 'grow-01', 'cloud');
  const cached = { telemetry: cloud, history: telemetry.appendHistory([], cloud) };
  let state = null;
  let point = cloud;
  let history = [];
  const persisted = [];
  const module = { exports: {} };
  const serviceModule = { exports: {} };
  vm.runInNewContext(serviceCode, { module: serviceModule, exports: serviceModule.exports, require: () => telemetry, process: { env: {} } });
  const modules = {
    react: { useState: () => [state, value => { state = value; }], useMemo: fn => fn(), useEffect: fn => fn() },
    'react-native': { Platform: { OS: 'android' } },
    './useSensorData': { __esModule: true, default: () => ({
      deviceId: 'grow-01', current: point, history, weekly: [], stale: false, cloudAvailable: true, localAvailable: point.source === 'local',
    }) },
    '../utils/fallbackTelemetry': {
      EMPTY_TELEMETRY: { temperature: null }, lastKnownTelemetryKey: () => 'cache',
      loadLastKnownTelemetry: async () => cached,
      persistLastKnownTelemetry: (_owner, current) => persisted.push(current.source),
    },
    '../store/useAppStore': { __esModule: true, default: select => select({ user: { id: 'owner' }, connectionMode: 'local' }) },
    '../store/deviceDirectory': { managedSetId: id => `device:${id}`, useDeviceDirectory: select => select({
      uid: 'owner', activeDeviceId: 'grow-01', devices: [{ deviceId: 'grow-01', ownershipEpoch: 3 }],
    }) },
    '../utils/realTelemetry': { realMeasuredTelemetry: reading => reading, hasMeasuredTelemetry: () => true },
    '../utils/telemetry': telemetry,
    '../services/localIotService': serviceModule.exports,
  };
  vm.runInNewContext(transpile(source), { module, exports: module.exports, require: name => modules[name] });
  const render = module.exports.default;
  render();
  await flush();
  const handoff = render();
  assert.equal(handoff.current.temperature, 24);
  assert.equal(handoff.isOffline, true);
  assert.equal(handoff.isLastKnown, true);
  assert.equal(handoff.source, 'last_known');
  assert.equal(handoff.history.length, 1);
  assert.equal(handoff.rawCurrent, null);
  assert.equal(handoff.rawHistory.length, 0);
  assert.equal(persisted.length, 0);

  point = telemetry.normalizeTelemetry(sample({ sampleSequence: 2, sampledUptimeMs: 4000, temp_c: 25 }), 'grow-01', 'local');
  history = telemetry.appendHistory([], point);
  const connected = render();
  assert.equal(connected.current.temperature, 25);
  assert.deepEqual(Array.from(connected.history, item => item.sampleSequence), [1, 2]);
  assert.deepEqual(persisted, ['local']);
});

test('the Android source picker enables Direct for paired devices without a legacy IP', () => {
  const source = fs.readFileSync(new URL('../src/components/IotConnectionModal.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } });
  let mode = 'cloud';
  let paired = false;
  const theme = new Proxy({}, { get: () => '#334433' });
  const jsx = (type, props, key) => ({ type, key, ...props });
  const modules = {
    react: { useEffect() {}, useMemo: run => run(), useState: initial => [initial, () => {}], useRef: current => ({ current }) },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: value => value } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'lucide-react-native': {},
    '../store/useAppStore': { __esModule: true, default: select => select({ user: { id: 'owner' }, connectionMode: mode, setConnectionMode: value => { mode = value; } }) },
    '../services/deviceTransport': { isDeviceTransportAvailable: () => true },
    '../services/ownedLocalWeb': {},
    '../store/deviceDirectory': { useDeviceDirectory: select => select({ uid: 'owner', activeDeviceId: 'grow-01', devices: paired ? [{ deviceId: 'grow-01', ownershipEpoch: 2 }] : [] }) },
    '../services/localIotService': { getLocalTransportError: () => 'Legacy builds require a fixed IP.' },
    '../theme/theme': { useThemeColors: () => theme, typography: {}, spacing: {}, borderRadius: {}, shadows: {} },
    '../utils/telemetry': {},
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => modules[name] });
  const findDirect = node => {
    if (Array.isArray(node)) return node.map(findDirect).find(Boolean);
    if (node?.accessibilityRole === 'radio' && node.key === 'local') return node;
    return node?.children && findDirect(node.children);
  };
  const render = () => exports.default({ activeSource: 'cloud' });
  assert.equal(findDirect(render()).disabled, true);
  paired = true;
  const pairedDirect = findDirect(render());
  assert.equal(pairedDirect.disabled, false);
  pairedDirect.onPress();
  assert.equal(mode, 'local');
  assert.equal(findDirect(render()).accessibilityState.checked, true);
});

test('strict local and cloud modes stop the other source and reject late responses',async()=>{
  const h=harness({localUrl:'http://192.168.0.42/status',mode:'local'});await flush();
  assert.equal(h.cloudSubscriptions.length,0);
  assert.equal(h.snapshot().source,'local');
  const initialRequests=h.requests.length;
  h.setMode('cloud');
  assert.equal(h.snapshot().source,null);
  h.emit(sample({lastUpdated:{toMillis:()=>100000}}));
  assert.equal(h.snapshot().source,'cloud');
  await h.advance(6000);assert.equal(h.requests.length,initialRequests);
  const cloud=h.cloudSubscriptions.at(-1);
  h.setMode('local');await flush();
  assert.equal(cloud.closed,true);
  cloud.success({exists:()=>true,data:()=>sample({sampleSequence:2}),metadata:{hasPendingWrites:false,fromCache:false}});
  assert.equal(h.snapshot().source,'local');
  assert.equal(h.snapshot().cloudAvailable,false);
  h.close();
});

test('local hardware is accepted only after a trusted board identity is established',async()=>{
  const h=harness({localUrl:'http://192.168.0.42/status',hardwareId:''});await flush();
  assert.equal(h.requests.length,0);
  assert.equal(h.snapshot().current,null);
  h.emit(sample({lastUpdated:{toMillis:()=>100000}}),{hasPendingWrites:false,fromCache:true});await flush();
  assert.equal(h.requests.length,0);
  assert.equal(h.snapshot().current,null);
  h.emit(sample({lastUpdated:{toMillis:()=>100000}}));await flush();
  assert.equal(h.requests.length,1);
  assert.equal(h.snapshot().source,'local');
  h.close();
});

test('one shared subscription selects only the configured devices document',()=>{
  const h=harness();h.mount();
  assert.equal(h.cloudSubscriptions.length,1);assert.deepEqual(h.paths[0],['devices','grow-01']);
  h.emit(sample({lastUpdated:{toMillis:()=>100000}}));
  assert.equal(h.snapshot().current.tds,950);assert.equal(h.snapshot().history.length,1);
  h.unmount();assert.equal(h.cloudSubscriptions[0].closed,false);h.close();assert.equal(h.cloudSubscriptions[0].closed,false);
});
test('missing configuration produces an actionable error and no global query',()=>{
  const h=harness({deviceId:''});assert.equal(h.paths.length,0);assert.match(h.snapshot().error,/Settings/);assert.equal(h.snapshot().current,null);h.close();
});
test('a build-level device ID does not subscribe a fresh account to telemetry', () => {
  const h = harness({ deviceId: 'grow-01', localUrl: 'http://192.168.0.42/status', assigned: false });
  assert.deepEqual(h.paths, []);
  assert.deepEqual(h.requests, []);
  assert.equal(h.snapshot().current, null);
  h.close();
});
test('retired demo assignments never open telemetry listeners', () => {
  const h = harness({ deviceId: 'esp32-farm-001' });
  h.configureLegacySets();
  h.mount('set-main');
  assert.equal(h.paths.length, 0);
  assert.equal(h.snapshot().current, null);
  assert.match(h.snapshot().error, /Assign a Firebase device ID/);
  h.close();
});

test('a real saved set takes priority over the build default and survives retired preference values', () => {
  const h = harness({ deviceId: 'ESP32S3_001' });
  const store = {
    user: { id: 'owner', preferences: { deviceId: 'esp32-farm-001' } },
    sensorSets: [{ id: 'set-main', deviceId: 'saved-board' }, { id: 'set-dwc', deviceId: 'esp32-farm-02' }],
    deviceIdsBySet: { owner: { 'set-main': 'esp32-farm-01' }, other: { 'set-dwc': 'other-board' } },
  };
  assert.equal(h.resolve(store, 'owner', 'set-main'), 'saved-board');
  assert.equal(h.resolve(store, 'owner', 'set-dwc'), '');
  h.close();
});
test('cloud history stays empty for missing documents and null stays null',()=>{
  const h=harness();h.emit(null);assert.equal(h.snapshot().history.length,0);assert.match(h.snapshot().error,/Check the Firebase device ID in Settings/);
  h.emit(sample({temp_c:null,lastUpdated:{toMillis:()=>100000}}));assert.equal(h.snapshot().current.temperature,null);h.close();
});
test('stale timer advances without a new cloud snapshot; duplicate uploads do not invent samples',async()=>{
  const h=harness();h.emit(sample({lastUpdated:{toMillis:()=>100000}}));
  h.emit(sample({lastUpdated:{toMillis:()=>100000}}));assert.equal(h.snapshot().history.length,1);
  await h.advance(31000);assert.equal(h.snapshot().stale,true);await h.advance(80000);assert.equal(h.store.isDeviceOnline,false);h.close();
});
test('the saved local binding is preferred; lifecycle pauses polling and resumes immediately',async()=>{
  const h=harness({localUrl:'http://192.168.0.42/status'});await flush();
  h.emit(sample({temp_c:29,lastUpdated:{toMillis:()=>100000}}));assert.equal(h.snapshot().source,'local');assert.equal(h.snapshot().current.temperature,24);
  h.app('background');const count=h.requests.length;await h.advance(30000);assert.equal(h.requests.length,count);
  h.app('active');await flush();assert.equal(h.requests.length,count+1);h.close();
});
test('HTTP timeout keeps one request in flight and falls back to authenticated cloud',async()=>{
  const h=harness({localUrl:'http://192.168.0.42/status',fetcher:()=>new Promise(()=>{})});
  h.emit(sample({lastUpdated:{toMillis:()=>100000}}));await h.advance(1999);assert.equal(h.requests.length,1);
  await h.advance(1);assert.match(h.snapshot().localError,/timed out/);assert.equal(h.snapshot().source,'cloud');assert.equal(h.requests[0].options.signal.aborted,true);
  await h.advance(1999);assert.equal(h.requests.length,1);await h.advance(1);assert.equal(h.requests.length,2);h.close();
});
test('wrong local identity never replaces selected cloud data; auth change clears session history',async()=>{
  const h=harness({localUrl:'http://192.168.0.42/status',fetcher:async()=>({ok:true,json:async()=>sample({deviceId:'other'})})});await flush();
  assert.equal(h.snapshot().current,null);assert.match(h.snapshot().localError,/identity/);
  h.emit(sample({lastUpdated:{toMillis:()=>100000}}));assert.equal(h.snapshot().source,'cloud');
  h.auth('new-owner');assert.equal(h.snapshot().history.length,0);assert.equal(h.snapshot().current,null);h.close();
});
test('foreground resume retries immediately after cancelling an in-flight request',async()=>{
  const h=harness({localUrl:'http://192.168.0.42/status',fetcher:(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted'))))});
  h.app('background');h.app('active');await flush();await h.advance(0);
  assert.equal(h.requests.length,2);h.close();
});
test('unmounting the final consumer releases its connection after navigation grace period',async()=>{
  const h=harness();h.emit(sample({lastUpdated:{toMillis:()=>100000}}));assert.equal(h.snapshot().history.length,1);
  h.close();await h.advance(1000);assert.equal(h.snapshot().current,null);assert.equal(h.snapshot().history.length,0);
});
test('late cloud errors from a previous account cannot alter the new account state',()=>{
  const h=harness();const previous=h.cloudSubscriptions[0];h.auth('new-owner');
  previous.error(new Error('permission denied for previous owner'));
  assert.equal(h.snapshot().cloudError,null);h.close();
});
test('successful HTTP polling respects the configured sensor interval and deduplicates identical samples',async()=>{
  const h=harness({localUrl:'http://192.168.0.42/status',fetcher:async()=>({ok:true,json:async()=>sample({readIntervalMs:5000})})});await flush();
  await h.advance(4999);assert.equal(h.requests.length,1);await h.advance(1);assert.equal(h.requests.length,2);assert.equal(h.snapshot().history.length,1);h.close();
});

 test('changing the selected device clears history and rejects late old-device callbacks',()=>{
 const h=harness();h.emit(sample());const previous=h.cloudSubscriptions.at(-1);
 h.selectDevice('grow-02');assert.deepEqual(h.paths.at(-1),['devices','grow-02']);assert.equal(h.snapshot().current,null);assert.equal(h.snapshot().history.length,0);
 previous.success({exists:()=>true,data:()=>sample(),metadata:{hasPendingWrites:false}});assert.equal(h.snapshot().current,null);
 h.emit(sample({deviceId:'grow-02',hardwareId:'esp32-second'}));assert.equal(h.snapshot().current.deviceId,'grow-02');
 h.selectDevice('someone-elses-device','other-user');assert.deepEqual(h.paths.at(-1),['devices','grow-02']);h.close();
 });

test('the selected Firestore listener retries after a terminal error and resumes readings', async () => {
  const h = harness();
  h.cloudSubscriptions[0].error(new Error('Connection interrupted'));
  assert.equal(h.cloudSubscriptions[0].closed, true);
  await h.advance(1000);
  assert.equal(h.cloudSubscriptions.length, 2);
  assert.deepEqual(h.paths[1], ['devices', 'grow-01']);
  h.emit(sample({lastUpdated:{toMillis:()=>101000}}));
  assert.equal(h.snapshot().cloudError, null);
  assert.equal(h.snapshot().current.temperature, 24);
  h.close();
});

test('legacy device assignments resolve by their explicit set IDs', () => {
  const h = harness();
  const store = {
    user: { id: 'owner' },
    activeSensorSetId: 'set-dwc',
    deviceIds: { owner: 'legacy-methi' },
    deviceIdsBySet: { owner: { 'set-main': 'methi-esp', 'set-dwc': 'basil-esp' } },
  };
  assert.equal(h.resolve(store, 'owner', 'set-dwc'), 'basil-esp');
  assert.equal(h.resolve(store, 'owner'), 'methi-esp');
  assert.equal(h.resolve(store, 'owner', 'set-main'), 'methi-esp');
  assert.equal(h.resolve({ ...store, deviceIdsBySet: {} }, 'owner', 'set-main'), 'legacy-methi');
  assert.equal(h.resolve({ user: { id: 'owner', preferences: { deviceIdsBySet: { 'set-main': 'cloud-methi' } } } }, 'owner', 'set-main'), 'cloud-methi');
  h.close();
});

test('scoped log listeners stay on their explicit device assignments', () => {
  const h = harness();
  h.configureSets('set-main');
  h.mount('set-main');
  const methi = h.cloudSubscriptions.at(-1);
  h.mount('set-dwc');
  assert.equal(methi.closed, false);
  assert.deepEqual(methi.path, ['devices', 'methi-esp']);
  assert.deepEqual(h.cloudSubscriptions.at(-1).path, ['devices', 'basil-esp']);
  h.close();
});

test('background and foreground transitions retain the Firestore listener', () => {
  const h = harness();
  h.app('background');
  h.app('active');
  assert.equal(h.cloudSubscriptions.length, 1);
  assert.equal(h.cloudSubscriptions[0].closed, false);
  h.close();
});

test('Firestore telemetry stays fresh between regular uploads slower than the sensor read interval', async () => {
  const h = harness();
  h.emit(sample({ lastUpdated: { toMillis: () => 100000 } }));
  await h.advance(20000);
  h.emit(sample({ sampleSequence: 2, lastUpdated: { toMillis: () => 120000 } }));
  await h.advance(18000);
  assert.equal(h.snapshot().stale, false);
  await h.advance(43000);
  assert.equal(h.snapshot().stale, true);
  h.close();
});


test('initial cloud reads tolerate the upload interval and a delayed upload does not permanently inflate freshness', async () => {
 const h = harness();
 h.emit(sample({ lastUpdated: { toMillis: () => 100000 } }));
 await h.advance(12000);
 assert.equal(h.snapshot().stale, false);
 assert.equal(h.snapshot().current.temperature, 24);
 h.emit(sample({ sampleSequence: 2, lastUpdated: { toMillis: () => 112000 } }));
 await h.advance(12000);
 h.emit(sample({ sampleSequence: 3, lastUpdated: { toMillis: () => 124000 } }));
 await h.advance(120000);
 h.emit(sample({ sampleSequence: 4, lastUpdated: { toMillis: () => 244000 } }));
 assert.equal(h.snapshot().current.uploadIntervalMs, 12000);
 await h.advance(37000);
 assert.equal(h.snapshot().stale, true);
 assert.equal(h.snapshot().current.temperature, 24);
 h.close();
});


test('switching sets preserves each device history without mixing readings', () => {
 const h = harness();
 h.emit(sample({ lastUpdated: { toMillis: () => 100000 } }));
 assert.equal(h.snapshot().history.length, 1);
 h.selectDevice('grow-02');
 assert.equal(h.snapshot().history.length, 0);
 h.emit(sample({ deviceId: 'grow-02', hardwareId: 'esp32-bbcc', bootId: 'boot-b', temp_c: 29, lastUpdated: { toMillis: () => 100000 } }));
 assert.equal(h.snapshot().current.temperature, 29);
 h.selectDevice('grow-01');
 assert.equal(h.snapshot().current.temperature, 24);
 assert.equal(h.snapshot().history.length, 1);
 assert.equal(h.snapshot().history[0].deviceId, 'grow-01');
 h.close();
});


test('unchanged freshness ticks keep a stable snapshot instead of rerendering log forms every second', async () => {
  const h = harness();
  h.emit(sample({ lastUpdated: { toMillis: () => 100000 } }));
  const before = h.snapshot();
  await h.advance(2000);
  assert.equal(h.snapshot(), before);
  await h.advance(90000);
  assert.equal(h.snapshot().stale, true);
  assert.notEqual(h.snapshot(), before);
  h.close();
});
