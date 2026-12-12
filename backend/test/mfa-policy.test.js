import test from 'node:test';
import assert from 'node:assert/strict';
import {mfaPolicyUpdate} from '../src/security/mfa-policy.js';
import {validAuthVersion} from '../src/security/mfa.js';
test('MFA policy needs enrollment, blocks self-change, rotates authentication version and fails closed',()=>{
 assert.throws(()=>mfaPolicyUpdate({_id:'u'},'admin',true));
 assert.throws(()=>mfaPolicyUpdate({_id:'u',mfa:{}},'u',true));
 assert.throws(()=>mfaPolicyUpdate({_id:'u',mfa:{}},'admin','true'));
 const {filter,update}=mfaPolicyUpdate({_id:'u',mfa:{},authVersion:'old'},'admin',true);
 assert.equal(filter.authVersion,'old');assert.equal(update.$set.mfaRequired,true);assert.notEqual(update.$set.authVersion,'old');
 assert.equal(validAuthVersion({mfaRequired:true},{mfaVerified:true}),false);
 assert.equal(validAuthVersion({mfaRequired:true,mfa:{}},{mfaVerified:false}),false);
 assert.equal(validAuthVersion({mfaRequired:true,mfa:{}},{mfaVerified:true}),true);
});
