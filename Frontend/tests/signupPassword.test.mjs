import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordGuidance, signupChecks, signupPasswordError } from '../src/utils/signupPassword.mjs';

test('password hints and signup validation require the same four checks', () => {
  for (const [value, missing] of [['Grower1',0],['grower12',1],['GROWER12',2],['Greenery',3],['Aa1🌿🌿🌿',0]]) {
    const checks = signupChecks(value, 8);
    assert.equal(checks[missing].met, false);
    assert.ok(signupPasswordError(value, value, 8));
  }
  for (const value of ['Grower12','Grower1@','Grower123 #']) {
    assert.equal(signupPasswordError(value, value, 8), '');
    assert.match(signupPasswordError(value, '', 8), /Confirm/);
    assert.match(signupPasswordError(value, value + ' ', 8), /do not match/);
  }
});

test('inline feedback suggests missing requirements, then confirms completion', () => {
  const guidance = value => passwordGuidance(signupChecks(value, 8));
  assert.equal(guidance('lettuces'), 'Add a capital letter and a number.');
  assert.equal(guidance('Lettuce'), 'Add 1 more character and a number.');
  assert.equal(guidance('Lettuce1'), 'Password meets all requirements.');
});
