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

function mountSidebar(width = 1200) {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const state = [];
  let stateIndex = 0;
  let mounted = false;
  let cleanup;
  const visits = [];
  const jsx = (type, props) => ({ type, props });
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      useRef: initial => {
        const slot = stateIndex++;
        return state[slot] ??= { current: initial };
      },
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
      useWindowDimensions: () => ({ width, height: 900 }),
      Pressable: 'Pressable', Text: 'Text', View: 'View',
    },
    'expo-router': { usePathname: () => '/dashboard' },
    '../store/useAppStore': selector => selector({ user: { role: 'farmer', name: 'Test farmer' } }),
    '../theme/theme': { useThemeColors: () => ({}) },
    '../utils/appNavigation': navigation,
    './transitions/ThemeTransition': { useThemeSwitch: () => () => {} },
    './transitions/ScreenTransitionProvider': { useNavigationTransition: () => (...visit) => visits.push(visit) },
  };
  const exports = {};
  runInNewContext(outputText, { exports, window, document, require: name => modules[name] ?? {} });

  function find(element, match) {
    if (Array.isArray(element)) return element.map(child => find(child, match)).find(Boolean);
    if (match(element)) return element;
    const children = element?.props?.children;
    return (Array.isArray(children) ? children : [children]).map(child => child && find(child, match)).find(Boolean);
  }

  return {
    window,
    document,
    visits,
    primary() {
      stateIndex = 0;
      return find(exports.Sidebar({}), element => element?.props?.testID === 'desktop-primary-navigation').props;
    },
    dashboard(name = 'Dashboard') {
      stateIndex = 0;
      const tree = exports.Sidebar({});
      const trigger = find(tree, element => element?.props?.accessibilityLabel === name);
      const label = find(trigger, element => element?.props?.dataSet?.hygrowRailLabel);
      return { trigger: trigger.props, titleVisible: label.props.dataSet.hgShown === 'true' };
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
  assert.equal(sidebar.dashboard().trigger['aria-current'], 'page');

  trigger.onPressIn();
  assert.equal(sidebar.dashboard().titleVisible, true);
  sidebar.document.visibilityState = 'hidden';
  sidebar.document.dispatchEvent(new Event('visibilitychange'));
  sidebar.document.visibilityState = 'visible';
  sidebar.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(sidebar.dashboard().titleVisible, false);
  assert.equal(sidebar.dashboard().trigger['aria-current'], 'page');

  trigger.onHoverIn();
  assert.equal(sidebar.dashboard().titleVisible, true);
  sidebar.unmount();
  sidebar.window.dispatchEvent(new Event('blur'));
  sidebar.document.visibilityState = 'hidden';
  sidebar.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(sidebar.dashboard().titleVisible, true);
});

test('the sidebar keeps real link URLs and leaves modified clicks to the browser', () => {
  const sidebar = mountSidebar();
  const { trigger } = sidebar.dashboard();
  assert.equal(trigger.href, '/dashboard');

  let prevented = 0;
  const click = { button: 0, preventDefault() { prevented += 1; } };
  trigger.onPress({ ...click, ctrlKey: true });
  assert.equal(prevented, 0);
  assert.deepEqual(sidebar.visits, []);
  trigger.onPress(click);
  assert.equal(prevented, 1);
  assert.deepEqual(sidebar.visits, [['/dashboard', 'Dashboard', 'sidebar']]);
  sidebar.unmount();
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

test('the hovered icon and its neighbours follow the pointer without moving link targets', () => {
  const sidebar = mountSidebar();
  const labels = navigation.getPrimaryNavigation('farmer').map(item => item.name);
  const distances = () => labels.map(name => sidebar.dashboard(name).trigger.dataSet.hgDistance);
  sidebar.dashboard('Plant Logs').trigger.onHoverIn();
  assert.deepEqual(distances(), ['2', '1', '0', '1', '2']);
  assert.deepEqual(labels.filter(name => sidebar.dashboard(name).titleVisible), ['Plant Logs']);
  sidebar.dashboard('Inventory').trigger.onHoverIn();
  assert.deepEqual(distances(), [undefined, '2', '1', '0', '1']);
  sidebar.dashboard('Inventory').trigger.onHoverOut();
  assert.ok(distances().every(value => value === undefined));
  sidebar.unmount();
});

test('the rail zooms continuously by pointer distance and resets transient styles on exit and blur', () => {
  const sidebar = mountSidebar();
  const nav = sidebar.primary();
  const links = Array.from({ length: 5 }, () => {
    const style = new Map();
    return { dataset: {}, style: { setProperty: style.set.bind(style), removeProperty: style.delete.bind(style) },
      zoom: () => Number(style.get('--hg-zoom') ?? 1) };
  });
  const slot = sidebar.dashboard().trigger.style.height;
  const currentTarget = { getBoundingClientRect: () => ({ top: 50 }), querySelectorAll: () => links };
  const move = (index, pointerType = 'mouse') => nav.onPointerMove({
    currentTarget, nativeEvent: { clientY: 50 + (index + 0.5) * slot, pointerType },
  });
  move(2, 'touch');
  assert.ok(links.every(link => link.zoom() === 1));
  move(2);
  assert.equal(links[2].zoom(), 1.75);
  assert.equal(links[1].zoom(), links[3].zoom());
  assert.equal(links[1].dataset.hgNear, 'true');
  assert.ok(links[1].zoom() > links[0].zoom());
  move(2.5);
  assert.equal(links[2].zoom(), links[3].zoom());
  assert.ok(links[2].zoom() > 1.4 && links[2].zoom() < 1.75);
  nav.onPointerLeave();
  assert.ok(links.every(link => link.zoom() === 1 && !link.dataset.hgNear));
  move(1);
  sidebar.window.dispatchEvent(new Event('blur'));
  assert.ok(links.every(link => link.zoom() === 1));
  sidebar.unmount();
});

test('the desktop rail gains room on wider screens while leaving labels collapsed', () => {
  for (const [width, railWidth, itemSize] of [[768, 62, 44], [1200, 70, 48], [1600, 78, 52]]) {
    const sidebar = mountSidebar(width);
    const metrics = navigation.getDesktopSidebarMetrics(width);
    assert.equal(metrics.railWidth, railWidth);
    assert.equal(metrics.inset, width >= 1100 ? 20 : 16);
    assert.equal(metrics.reservedWidth, railWidth + metrics.inset + 10);
    assert.equal(sidebar.dashboard().trigger.style.width, itemSize);
    assert.equal(sidebar.dashboard().titleVisible, false);
    sidebar.dashboard().trigger.onHoverIn();
    assert.equal(sidebar.dashboard().titleVisible, true);
    sidebar.unmount();
  }
});
