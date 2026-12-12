import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSlaMinutes,workflowDeadline,overdueFilter} from '../src/domain/approval-sla.js';
test('SLA is immutable workflow metadata, not a processing permission',()=>{
 const slaMinutes={Medium:60,High:30,Critical:15};
 assert.deepEqual(validateSlaMinutes(slaMinutes),slaMinutes);
 assert.throws(()=>validateSlaMinutes({...slaMinutes,Critical:0}));
 assert.throws(()=>validateSlaMinutes({...slaMinutes,Low:5}));
 assert.deepEqual(workflowDeadline({},'High','2026-01-01T00:00:00.000Z'),{});
 assert.deepEqual(workflowDeadline({slaMinutes},'High','2026-01-01T00:00:00.000Z'),{slaMinutes:30,dueAt:'2026-01-01T00:30:00.000Z'});
 assert.equal(overdueFilter('2026-01-01').status.$in.includes('Approved'),false);
});
