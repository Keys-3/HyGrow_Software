import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = fs.readFileSync(new URL('../src/components/PressableScale.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
function render(os, style, options = {}) {
  const react = { useRef: current => ({ current }), createElement: (type, props, ...children) => ({ type, props: { ...props, children } }), useState: initialize => [initialize()] };
  const modules = {
    react,
    'react-native': { Platform: { OS: os }, Pressable: 'Pressable', Easing: { out: easing => easing },
      Animated: { Value: class {}, createAnimatedComponent: () => 'AnimatedPressable',
        timing: (_, config) => ({ start: () => options.steps.push(config.toValue) }),
        sequence: animations => ({ start: () => animations.forEach(animation => animation.start()) }) } },
    'react-native-reanimated': { useReducedMotion: () => options.reduced ?? true },
  };
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: (name) => modules[name] });
  return module.exports.default({ style, children: 'Save', disabled: options.disabled ?? true, onPress: options.onPress });
}
test('native and browser buttons put sizing on the touch target rather than an inner wrapper', () => {
  const style = { flex: 1, width: '100%', minHeight: 44, padding: 12 };
  for (const os of ['android', 'ios', 'web']) {
    const element = render(os, style);
    const applied = typeof element.props.style === 'function' ? element.props.style({ pressed: false }) : element.props.style;
    assert.equal(applied[0], style);
    assert.equal(element.props.children[0], 'Save');
    assert.equal(element.props.disabled, true);
  }
});

test('a completed native press pulses once without delaying the action and a cancelled press settles', () => {
  const steps = [];
  let presses = 0;
  const { props } = render('ios', {}, { disabled: false, steps, reduced: false, onPress: () => { presses++; } });
  props.onPressIn();
  props.onPress();
  props.onPressOut();
  assert.equal(presses, 1);
  assert.deepEqual(steps, [0.985, 1.018, 1]);
  steps.length = 0;
  props.onPressIn();
  props.onPressOut();
  assert.deepEqual(steps, [0.985, 1]);
  assert.equal(presses, 1);
  const still = render('android', {}, { disabled: false, reduced: true, onPress: () => { presses++; } });
  still.props.onPress();
  assert.equal(presses, 2);
  assert.equal(still.type, 'Pressable');
});
