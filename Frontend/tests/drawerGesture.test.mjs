import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { clampDrawerProgress, drawerShouldOpen } from '../src/utils/drawerGesture.ts';

const source = readFileSync(new URL('../src/components/MobileNavigationShell.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});

function mountDrawer(platform = 'ios', { canSwipeOpen = true, initiallyPresented = false } = {}) {
  let presented = initiallyPresented;
  let backHandler;
  let haptics = 0;
  let active = false;
  let rejected = false;
  let x = 0;
  const callbacks = {};
  const panBuilder = {
    enabled() { return this; }, manualActivation() { return this; }, maxPointers() { return this; },
    onTouchesDown(callback) { callbacks.down = callback; return this; },
    onTouchesMove(callback) { callbacks.move = callback; return this; },
    onStart(callback) { callbacks.start = callback; return this; },
    onUpdate(callback) { callbacks.update = callback; return this; },
    onEnd(callback) { callbacks.end = callback; return this; },
  };
  const gestureState = {
    activate() { active = true; callbacks.start({ absoluteX: x }); },
    fail() { rejected = true; if (active) callbacks.end({ velocityX: 0 }, false); active = false; },
  };
  const jsx = (type, props) => ({ type, props });
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      createContext: () => ({ Provider: 'DrawerRootProvider' }),
      useCallback: callback => callback, useMemo: callback => callback(), useEffect: callback => callback(), useLayoutEffect() {},
      useRef: current => ({ current }), useState: () => [initiallyPresented, next => { presented = next; }],
    },
    'react-native': { Platform: { OS: platform }, View: 'View', StyleSheet: { create: styles => styles }, useWindowDimensions: () => ({ width: 390 }),
      BackHandler: { addEventListener: (_event, callback) => { backHandler = callback; return { remove() {} }; } } },
    'react-native-gesture-handler': {
      GestureDetector: 'GestureDetector',
      Gesture: { Pan: () => panBuilder },
    },
    'react-native-reanimated': {
      cancelAnimation() {}, ReduceMotion: { System: 'system' },
      useSharedValue: value => ({ value }),
      withSpring: (value, _config, finished) => { finished(true); return value; },
    },
    'react-native-worklets': { scheduleOnRN: (callback, ...args) => callback(...args), scheduleOnUI: callback => callback() },
    '../utils/drawerGesture': { clampDrawerProgress, drawerShouldOpen },
    '../utils/touchFeedback': { playSelectionHaptic() { haptics += 1; } },
    './MobileNavDrawer': { MobileNavDrawer: 'MobileNavDrawer' },
  };
  const exports = {};
  runInNewContext(outputText, { exports, require: name => modules[name] });
  const host = exports.MobileNavigationShell({ enabled: true, canSwipeOpen, children: () => null });
  const overlay = host.props.children.props.children[1];
  const { progress } = overlay.props.children.props;
  const touch = (y) => ({ allTouches: [{ x, absoluteX: x, absoluteY: y }] });
  return {
    start(startX, y = 100) {
      x = startX;
      rejected = false;
      callbacks.down(touch(y), gestureState);
    },
    drag(nextX, y = 100) {
      x = nextX;
      if (!rejected && !active) callbacks.move(touch(y), gestureState);
      if (active) callbacks.update({ absoluteX: x });
    },
    end(velocityX = 0, canceled = false) {
      if (active) callbacks.end({ velocityX }, !canceled);
      active = false;
    },
    progress: () => progress.value,
    presented: () => presented,
    haptics: () => haptics,
    pressBack: () => backHandler?.(),
  };
}

test('Android Back opens the drawer at a section root, closes an open drawer, and leaves details to the stack', () => {
  const root = mountDrawer('android');
  assert.equal(root.pressBack(), true);
  assert.equal(root.presented(), true);
  const open = mountDrawer('android', { initiallyPresented: true, canSwipeOpen: false });
  assert.equal(open.pressBack(), true);
  assert.equal(open.presented(), false);
  const detail = mountDrawer('android', { canSwipeOpen: false });
  assert.equal(detail.pressBack(), false);
  assert.equal(detail.presented(), false);
});

test('the sidebar follows a drag before release, including a reversal', () => {
  const drawer = mountDrawer();
  drawer.start(20);
  drawer.drag(35);
  drawer.drag(195);
  assert.equal(drawer.presented(), true);
  assert.equal(drawer.progress(), 0.5);
  drawer.drag(115);
  assert.equal(drawer.progress(), 0.25);
  drawer.end();
  assert.equal(drawer.presented(), false);
  assert.equal(drawer.haptics(), 0);
});

test('an Android near-edge fling opens, cancellation restores the drawer, and a swipe closes it', () => {
  const drawer = mountDrawer('android');
  drawer.start(44);
  drawer.drag(58);
  drawer.drag(138);
  drawer.end(1500);
  assert.equal(drawer.progress(), 1);
  drawer.start(200);
  drawer.drag(185);
  drawer.drag(25);
  assert.equal(drawer.progress(), 0.5);
  drawer.end(-1200, true);
  assert.equal(drawer.progress(), 1);
  assert.equal(drawer.haptics(), 1);
  drawer.start(200);
  drawer.drag(185);
  drawer.drag(85);
  drawer.end(-1200);
  assert.equal(drawer.progress(), 0);
  assert.equal(drawer.presented(), false);
  assert.equal(drawer.haptics(), 2);
});

test('vertical scroll, leftward drags, and swipes away from the closed drawer edge are ignored', () => {
  const drawer = mountDrawer();
  for (const [start, end, y] of [[12, 22, 148], [20, 8, 100], [65, 180, 100]]) {
    drawer.start(start);
    drawer.drag(end, y);
    drawer.end(1500);
    assert.equal(drawer.presented(), false);
  }
  assert.equal(drawerShouldOpen(0.1, 4000, 320), false);
  assert.equal(drawerShouldOpen(0.9, -4000, 320), true);
});
