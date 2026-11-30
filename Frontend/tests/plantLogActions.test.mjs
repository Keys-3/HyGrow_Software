import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { plantLogsInWindow } from '../src/utils/plantLogWindow.ts';
const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
const source = fs.readFileSync(new URL('../app/(tabs)/plants.js', import.meta.url), 'utf8');
const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
function* findActions(node, handler) {
  if (!node || typeof node !== 'object') return;
  const properties = node.type === 'JSXOpeningElement'
    ? node.attributes
    : node.type === 'ObjectExpression' ? node.properties : [];
  const prop = (name) => properties.find(item => (item.name || item.key)?.name === name);
  const value = (name) => prop(name)?.value?.expression ?? prop(name)?.value;
  const onPress = value('onPress') ?? value('onSave');
  if (onPress?.name === handler || onPress?.body?.callee?.name === handler) yield value;
  for (const child of Object.values(node).flat()) yield* findActions(child, handler);
}
for (const handler of ['handleSyncTodayAverage', 'handleFetchTodayLogForOpenedPlant']) {
  test(handler + ' allows saving without live samples and guards a save already in progress', () => {
    const action = findActions(ast, handler).next().value;
    assert.ok(action);
    const condition = action(handler === 'handleSyncTodayAverage' ? 'syncing' : 'disabled');
    assert.ok(condition);
    const evaluate = (isSyncing) => vm.runInNewContext(source.slice(condition.start, condition.end), {
      dailyLogger: { isSyncing, sampleCount: 0, isOffline: true },
      openedPlant: { id: 'plant-methi' }, sensorPlant: { id: 'plant-methi' },
    });
    assert.equal(evaluate(false), false);
    assert.equal(evaluate(true), true);
  });
}

test('restore buttons pass the intended crop scope instead of the native press event', () => {
  const scopes = [];
  const openedPlant = { id: 'plant-methi' };
  for (const action of findActions(ast, 'handleRestoreLogsFromDatabase')) {
    const expression = action('onPress');
    const onPress = vm.runInNewContext(source.slice(expression.start, expression.end), {
      handleRestoreLogsFromDatabase: scope => scopes.push(scope),
      openedPlant,
    });
    onPress({ nativeEvent: { target: 1 } });
  }
  assert.deepEqual(scopes, [openedPlant.id, undefined]);
});

test('saved log windows include the selected calendar days across a month boundary', () => {
  const records = ['2026-09-22', '2026-10-04', '2026-10-05', '2026-10-27', '2026-10-28', '2026-11-03', '2026-11-04']
    .map(dateString => ({ dateString }));
  const dates = period => plantLogsInWindow(records, period, '2026-11-03').map(({ dateString }) => dateString);
  assert.deepEqual(dates('7d'), ['2026-10-28', '2026-11-03']);
  assert.deepEqual(dates('30d'), ['2026-10-05', '2026-10-27', '2026-10-28', '2026-11-03']);
  assert.deepEqual(dates('365d'), records.map(({ dateString }) => dateString));
});
