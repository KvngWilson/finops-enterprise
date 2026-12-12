import test from 'node:test';
import assert from 'node:assert/strict';
import { clientProfile, accountSettings } from '../src/domain/profile-fields.js';
test('profile updates are optional and account settings cannot change money or ownership', () => {
  assert.deepEqual(clientProfile({contactName:'  Alex  '}), {contactName:'Alex'});
  assert.deepEqual(clientProfile({}), {});
  assert.deepEqual(accountSettings({nickname:''}), {nickname:''});
  assert.throws(()=>accountSettings({balanceMinor:100}));
  assert.throws(()=>accountSettings({}));
  assert.throws(()=>accountSettings({nickname:{$set:'x'}}));
});
