import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidSignupEmail } from '../src/utils/signupEmail.mjs';

test('the signup validator accepts common email addresses and rejects malformed ones', () => {
  for (const email of [' Grower+orders@Example.test ', 'name.surname@farm.example.in']) {
    assert.equal(isValidSignupEmail(email), true, email);
  }
  for (const email of ['name', 'a..b@example.test', '.a@example.test', 'a@-example.test', 'a@example..test', 'a b@example.test', 'a@example.test@another.test']) {
    assert.equal(isValidSignupEmail(email), false, email);
  }
});
