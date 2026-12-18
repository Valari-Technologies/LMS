import test from 'node:test';
import assert from 'node:assert/strict';

const { isValidEmail, getEmailError } = await import('../src/utils/emailValidation.js');

test('isValidEmail rejects a bare username with no @ (the login auto-append bug)', () => {
  assert.equal(isValidEmail('someuser'), false);
  assert.equal(isValidEmail('someuser@gmail.com'), true);
});

test('getEmailError surfaces a message for an invalid address and none for a valid one', () => {
  assert.equal(getEmailError('someuser'), 'Please enter a valid email address (e.g. name@example.com).');
  assert.equal(getEmailError('someuser@gmail.com'), '');
  assert.equal(getEmailError(''), '');
});
