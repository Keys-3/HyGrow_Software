import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as navigation from '../src/utils/appNavigation.ts';

const source = readFileSync(new URL('../src/components/Sidebar.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});

function mountSidebar() {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const state = [];
  let stateIndex = 0;
  let mounted = false;
  let cleanup;
  const jsx = (type, props) => ({ type, props });
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      useMemo: compute => compute(),
      useEffect: effect => {
        if (mounted) return;
        mounted = true;
        cleanup = effect();
      },
      useState: initial => {
        const slot = stateIndex++;
        if (!(slot in state)) state[slot] = initial;
        return [state[slot], change => { state[slot] = typeof change === 'function' ? change(state[slot]) : change; }];
      },
    },
    'react-native': {
      Platform: { OS: 'web', select: options => options.web ?? options.default },
      StyleSheet: { create: styles => styles, flatten: styles => Object.assign({}, ...styles) },
      Pressable: 'Pressable', Text: 'Text', View: 'View',
    },
    'expo-router': { usePathname: () => '/dashboard' },
    '../store/useAppStore': selector => selector({ user: { role: 'farmer', name: 'Test farmer' } }),
    '../theme/theme': { useThemeColors: () => ({}) },
    '../utils/appNavigation': navigation,
    './transitions/ScreenTransitionProvider': { useNavigationTransition: () => () => {} },
  };
  const exports = {};
  runInNewContext(outputText, { exports, window, document, require: name => modules[name] ?? {} });

  function find(element, match) {
    if (match(element)) return element;
    const children = element?.props?.children;
    return (Array.isArray(children) ? children : [children]).map(child => child && find(child, match)).find(Boolean);
  }

  return {
    window,
    document,
    dashboard() {
      stateIndex = 0;
      const tree = exports.Sidebar({});
      const trigger = find(tree, element => element?.props?.accessibilityLabel === 'Dashboard');
      const label = find(trigger, element => element?.props?.className?.startsWith('hg-magnify-label'));
      return { trigger: trigger.props, titleVisible: label.props.className.includes(' show') };
    },
    unmount: () => cleanup(),
  };
}

test('leaving a browser tab clears transient sidebar labels while the current route stays selected', () => {
  const sidebar = mountSidebar();
  const { trigger } = sidebar.dashboard();

  trigger.onHoverIn();
  assert.equal(sidebar.dashboard().titleVisible, true);
  sidebar.window.dispatchEvent(new Event('blur'));
  assert.equal(sidebar.dashboard().titleVisible, false);
  assert.equal(sidebar.dashboard().trigger.accessibilityState.selected, true);

  trigger.onPressIn();
  assert.equal(sidebar.dashboard().titleVisible, true);
  sidebar.document.visibilityState = 'hidden';
  sidebar.document.dispatchEvent(new Event('visibilitychange'));
  sidebar.document.visibilityState = 'visible';
  sidebar.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(sidebar.dashboard().titleVisible, false);
  assert.equal(sidebar.dashboard().trigger.accessibilityState.selected, true);

  trigger.onHoverIn();
  assert.equal(sidebar.dashboard().titleVisible, true);
  sidebar.unmount();
  sidebar.window.dispatchEvent(new Event('blur'));
  sidebar.document.visibilityState = 'hidden';
  sidebar.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(sidebar.dashboard().titleVisible, true);
});

test('pointer focus leaves the sidebar label transient and keyboard focus still reveals it', () => {
  const sidebar = mountSidebar();
  const { trigger } = sidebar.dashboard();
  trigger.onHoverIn();
  trigger.onFocus({ currentTarget: { matches: () => false } });
  trigger.onHoverOut();
  assert.equal(sidebar.dashboard().titleVisible, false);

  trigger.onFocus({ currentTarget: { matches: selector => selector === ':focus-visible' } });
  assert.equal(sidebar.dashboard().titleVisible, true);
  trigger.onBlur();
  assert.equal(sidebar.dashboard().titleVisible, false);
  sidebar.unmount();
});
