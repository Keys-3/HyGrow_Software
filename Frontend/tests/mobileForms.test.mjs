import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
function stylesFor(path, width, os = 'android') {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const declaration = ast.program.body.find((node) => node.type === 'VariableDeclaration' && node.declarations.some((item) => item.id.name === 'createStyles')).declarations.find((item) => item.id.name === 'createStyles');
  const factory = vm.runInNewContext('(' + source.slice(declaration.init.start, declaration.init.end) + ')', {
    StyleSheet: { create: (styles) => styles }, typography: {}, displayFont: 'Georgia', Platform: { OS: os, select: (values) => values[os] || values.default || {} },
    spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 }, borderRadius: { sm: 8, md: 12, lg: 16, xl: 24 },
    buttonLabelAlignment: { textAlign: 'center', includeFontPadding: false },
  });
  const colors = new Proxy({ adapt: (light) => light }, { get: (target, key) => target[key] ?? '#123456' });
  return path.endsWith('/AccountForm.js') ? factory(colors, width < 360, false, width) : factory(colors, width);
}

test('signup phone role cards and contact fields fit without horizontal expansion', () => {
  for (const os of ['android', 'ios', 'web']) for (const width of [320, 360, 390, 430]) {
    const styles = stylesFor('../src/components/auth/AccountForm.js', width, os);
    assert.equal(styles.role.flex, 1);
    assert.equal(styles.role.minWidth, 0);
    assert.equal(styles.input.minWidth, 0);
    assert.equal(styles.paired.flex, 1);
    assert.equal(styles.inputWrapper.minWidth, 0);
    assert.equal(styles.primaryButtonText.textAlign, 'center');
    assert.equal(styles.primaryButtonText.includeFontPadding, false);
  }
  for (const [width, os] of [[834, 'ios'], [1194, 'ios'], [834, 'web'], [1440, 'web']]) {
    const styles = stylesFor('../src/components/auth/AccountForm.js', width, os);
    assert.equal(styles.role.flexDirection, 'row');
    assert.equal(styles.role.minHeight, 54);
    assert.equal(styles.row.flexDirection, 'row');
  }
});


test('compact product cards reserve one full row for either Add or quantity controls', () => {
  const styles = stylesFor('../src/components/MarketListingCard.js', 320);
  assert.equal(styles.compact.flexDirection, 'column');
  assert.equal(styles.compact.alignItems, 'stretch');
  assert.equal(styles.full.width, '100%');
  assert.equal(styles.add.minHeight, styles.icon.height);
  assert.ok(styles.icon.width >= 44 && styles.icon.height >= 44);
});

test('inventory and checkout fields retain natural height when stacked on narrow screens', () => {
  for (const path of ['../app/(tabs)/inventory/edit.js', '../src/components/DeliveryAddresses.js']) {
    for (const width of [320, 360, 390, 430]) {
      const styles = stylesFor(path, width);
      if (path.endsWith('DeliveryAddresses.js')) {
        assert.equal(styles.fields.width, '100%');
        assert.equal(styles.group.minWidth, 0);
        assert.equal(styles.input.minWidth, 0);
        assert.ok(styles.input.minHeight >= 44);
        continue;
      }
      assert.equal(styles.row.flexDirection, 'column');
      assert.equal(styles.formField.flexBasis, 'auto');
      assert.equal(styles.formField.flexGrow, 0);
      assert.equal(styles.formField.flexShrink, 0);
      assert.equal(styles.formField.width, '100%');
      assert.equal((styles.input || styles.textInput).minWidth, 0);
    }
  }
});
test('plant forms reference defined styles for every field and save action', () => {
  const source = fs.readFileSync(new URL('../app/(tabs)/plants.js', import.meta.url), 'utf8');
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const keys = new Set(), references = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee?.object?.name === 'StyleSheet' && node.callee?.property?.name === 'create') node.arguments[0]?.properties?.forEach((property) => keys.add(property.key?.name));
    if (node.type === 'MemberExpression' && node.object?.name === 'styles' && !node.computed) references.add(node.property.name);
    for (const value of Object.values(node)) for (const child of Array.isArray(value) ? value : [value]) walk(child);
  }
  walk(ast);
  assert.deepEqual([...references].filter((name) => !keys.has(name)), []);
});

test('the account form mounts its interactive content independently of the app background', () => {
  const source = fs.readFileSync(new URL('../src/components/auth/AccountForm.js', import.meta.url), 'utf8');
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const form = ast.program.body.find(node => node.type === 'ExportDefaultDeclaration').declaration;
  const layout = form.body.body.at(-1).argument;
  const children = layout.children.filter(node => node.type === 'JSXElement');
  assert.ok(children.some(node => node.openingElement.name.name === 'AuthStage'));
  const stage = fs.readFileSync(new URL('../src/components/auth/AuthStage.js', import.meta.url), 'utf8');
  assert.match(stage, /<KeyboardAvoidingView/);
  assert.doesNotMatch(stage + source, /<ScrollView|<Image|adminPasskey|key: 'admin'/);
  assert.match(source, /key: 'farmer'/);
  assert.match(source, /key: 'customer'/);
});

test('direct visits to each auth page load the app shell on Coolify', () => {
  const config = fs.readFileSync(new URL('../../deploy/nginx.coolify.conf', import.meta.url), 'utf8');
  const routes = [...config.matchAll(/location ~ (\S+) \{([^}]+)\}/g)]
    .filter(([, , block]) => block.includes('try_files /app-shell.html'))
    .map(([, rule]) => new RegExp(rule));
  const servesShell = path => routes.some(route => route.test(path));
  for (const file of fs.readdirSync(new URL('../app/(auth)/', import.meta.url))) {
    if (!/^[^_].*\.[jt]sx?$/.test(file)) continue;
    const path = '/' + file.split('.')[0];
    assert.ok(servesShell(path), path);
    assert.ok(servesShell(path + '/'), path + '/');
    assert.ok(!servesShell(path + '-unknown'));
  }
});
