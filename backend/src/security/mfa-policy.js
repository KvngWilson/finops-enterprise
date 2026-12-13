import {randomUUID} from 'node:crypto';
import {fail} from '../domain/errors.js';
import {authVersion} from './mfa.js';
export function mfaPolicyUpdate(target,actorId,required) {
  if(typeof required!=='boolean')fail(400,'VALIDATION','required must be boolean');
  if(target.userId===actorId)fail(400,'SELF_MODIFICATION','Another administrator must change your MFA policy');
  if(required&&!target.mfa)fail(409,'MFA_ENROLLMENT_REQUIRED','User must enroll in MFA before the requirement is enabled');
  return {filter:{userId:target.userId,authVersion:authVersion(target),...(required?{mfa:{$exists:true}}:{})},update:{$set:{mfaRequired:required,authVersion:randomUUID(),updatedAt:new Date().toISOString()}}};
}
