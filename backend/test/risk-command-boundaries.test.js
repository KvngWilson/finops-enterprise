import test from 'node:test';
import assert from 'node:assert/strict';
import { createRiskTransferCommands } from '../src/services/risk-transfer-commands.js';
import { createApprovalCommands } from '../src/services/approval-commands.js';

test('transfer replay preserves original record and rejects changed payload', async () => {
  const body = { sourceAccountId: 'a', destinationAccountId: 'b', amountMinor: 100, currency: 'CAD', description: 'test', idempotencyKey: 'key' };
  const record = { ...body, transactionId: 'tx' };
  const commands = createRiskTransferCommands({ transactions: { findOne: async query => { assert.deepEqual(query, { idempotencyKey: 'key' }); return record; } } });
  assert.deepEqual(await commands.initiateTransfer(body), { record, replayed: true });
  await assert.rejects(commands.initiateTransfer({ ...body, amountMinor: 200 }), { code: 'IDEMPOTENCY_CONFLICT' });
});

test('approval gate checks authoritative records using the caller transaction session', async () => {
  const session = {};
  const assessment = { riskScore: 75, riskLevel: 'High', approvalRequired: true };
  let approved = false;
  const commands = createApprovalCommands({ riskAssessments: { findOne: async (query, options) => { assert.deepEqual(query, { assessmentId: 'risk', transactionId: 'tx' }); assert.equal(options.session, session); return assessment; } }, approvalWorkflows: { findOne: async (query, options) => { assert.deepEqual(query, { workflowId: 'wf', transactionId: 'tx', status: 'Approved' }); assert.equal(options.session, session); return approved ? {} : null; } } });
  const transaction = { ...assessment, transactionId: 'tx', riskAssessmentId: 'risk', approvalWorkflowId: 'wf', approvalStatus: 'Approved' };
  await assert.rejects(commands.requireApproval({ transactionId: 'tx' }, session), { code: 'RISK_ASSESSMENT_REQUIRED' });
  await assert.rejects(commands.requireApproval({ ...transaction, riskScore: 1 }, session), { code: 'RISK_ASSESSMENT_INVALID' });
  await assert.rejects(commands.requireApproval(transaction, session), { code: 'APPROVAL_REQUIRED' });
  approved = true;
  await commands.requireApproval(transaction, session);
});
