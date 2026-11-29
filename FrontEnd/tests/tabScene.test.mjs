import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const route = readFileSync(new URL('../app/(tabs)/_layout.js', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(route, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});

function mountTabs(platform) {
  let focused = true;
  const jsx = (type, props) => ({ type, props });
  const Tabs = Object.assign(() => null, { Screen: 'Screen', Protected: 'Protected' });
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useMemo: (create) => create(), useState: (value) => [value, () => {}] },
    'react-native': {
      Platform: { OS: platform, select: (options) => options[platform] ?? options.default },
      StyleSheet: { create: (styles) => styles },
      useWindowDimensions: () => ({ width: 1200 }),
      Text: 'Text',
      View: 'View',
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0 }) },
    'expo-router': {
      Tabs,
      useIsFocused: () => focused,
      usePathname: () => '/dashboard',
      useRouter: () => ({}),
    },
    '../../src/hooks/useAuth': () => ({ user: { role: 'farmer' }, isAuthenticated: true, authInitialized: true }),
    '../../src/store/useAppStore': () => () => {},
    '../../src/theme/theme': { useThemeColors: () => ({}), borderRadius: {} },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (name) => modules[name] ?? (() => null),
  });

  function findTabs(element) {
    if (element?.type === Tabs) return element;
    const children = element?.props?.children;
    return (Array.isArray(children) ? children : [children]).map(child =>
      child ? findTabs(child) : null
    ).find(Boolean);
  }

  return {
    ...findTabs(exports.default()).props,
    focus: (value) => { focused = value; },
  };
}

test('web tab scenes retain their children and hide on blur', () => {
  const tabs = mountTabs('web');
  const child = { name: 'Dashboard scene' };
  const scene = tabs.screenLayout({ children: child });
  const render = () => scene.type(scene.props);
  const isHidden = (view) => view.props.style.some((style) => style?.display === 'none');

  assert.equal(isHidden(render()), false);
  tabs.focus(false);
  assert.equal(isHidden(render()), true);
  assert.equal(render().props.children, child);
  tabs.focus(true);
  assert.equal(isHidden(render()), false);
});

test('native tabs keep their platform scene handling', () => {
  for (const platform of ['android', 'ios']) {
    const tabs = mountTabs(platform);
    assert.equal(tabs.screenLayout, undefined);
    assert.equal(tabs.backBehavior, undefined);
  }
});

test('web tabs retain each visit in browser history', () => {
  assert.equal(mountTabs('web').backBehavior, 'fullHistory');
});
