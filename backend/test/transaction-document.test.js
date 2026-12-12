import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDocument } from '../src/domain/transaction-document.js';
test('document constraints reject traversal, executable extensions, control bytes, oversized and invalid slots',()=>{
  assert.equal(validateDocument({name:'Evidence.txt',content:'Example',slot:1}).name,'Evidence.txt');
  for (const invalid of [{name:'../x.txt'},{name:'x.html'},{content:'\u0000'},{content:'é'.repeat(9000)},{slot:11},{slot:'1'}]) assert.throws(()=>validateDocument({name:'x.txt',content:'ok',slot:1,...invalid}));
});
