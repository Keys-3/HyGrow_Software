import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
const source = fs.readFileSync(new URL('../app/(tabs)/plants.js', import.meta.url), 'utf8');
const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
function* findButtons(node, handler) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'JSXOpeningElement') {
    const expression = node.attributes.find(attr => attr.name?.name === 'onPress')?.value?.expression;
    if (expression?.name === handler || expression?.body?.callee?.name === handler) yield node;
  }
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      yield* findButtons(child, handler);
    }
  }
}
for (const handler of ['handleSyncTodayAverage', 'handleFetchTodayLogForOpenedPlant']) {
  test(handler + ' is clickable with sensors off and no live samples, and blocks duplicate saves', () => {
    const button = findButtons(ast, handler).next().value;
    assert.ok(button);
    const condition = button.attributes.find((attr) => attr.name?.name === 'disabled').value.expression;
    const evaluate = (isSyncing) => vm.runInNewContext(source.slice(condition.start, condition.end), {
      dailyLogger: { isSyncing, sampleCount: 0, isOffline: true },
      isFetchingSinglePlant: false,
      openedPlant: { id: 'plant-methi' }, sensorPlant: { id: 'plant-methi' },
    });
    assert.equal(evaluate(false), false);
    assert.equal(evaluate(true), true);
  });
}

test('restore buttons pass the intended crop scope instead of the native press event', () => {
  const scopes = [];
  const openedPlant = { id: 'plant-methi' };
  for (const button of findButtons(ast, 'handleRestoreLogsFromDatabase')) {
    const expression = button.attributes.find(attr => attr.name?.name === 'onPress').value.expression;
    const onPress = vm.runInNewContext(source.slice(expression.start, expression.end), {
      handleRestoreLogsFromDatabase: scope => scopes.push(scope),
      openedPlant,
    });
    onPress({ nativeEvent: { target: 1 } });
  }
  assert.deepEqual(scopes, [openedPlant.id, undefined, undefined]);
});
