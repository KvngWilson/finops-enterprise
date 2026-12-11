import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRiskQueries } from '../src/services/risk-queries.js';
import { aggregatePage } from '../src/services/risk-query-utils.js';

test('aggregation pagination bounds page size and returns matching count', async () => {
  const collection = { aggregate(pipeline) {
    assert.deepEqual(pipeline.at(-1).$facet.data, [{ $sort: { createdAt: -1 } }, { $skip: 100 }, { $limit: 100 }]);
    return { toArray: async () => [{ data: [{ id: 1 }], count: [{ total: 101 }] }] };
  } };
  assert.deepEqual(await aggregatePage(collection, [], { createdAt: -1 }, { page: 2, pageSize: 500 }), { data: [{ id: 1 }], pagination: { page: 2, pageSize: 100, total: 101, totalPages: 2 } });
});

test('workflow validation precedes database reads', async () => {
  const queries = createRiskQueries({});
  await assert.rejects(queries.listWorkflows({ minAmount: -1 }), { code: 'INVALID_AMOUNT' });
  await assert.rejects(queries.listAssessments({ maxScore: 101 }), { code: 'INVALID_SCORE' });
});

test('Mongo read model joins, filters, orders and pages workflow and assessment records', { skip: !process.env.RUN_INTEGRATION }, async () => {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://localhost:27017/?replicaSet=rs0');
  const db = client.db('finops_query_' + randomUUID().replaceAll('-', ''));
  try {
    await client.connect();
    const transactions = db.collection('transactions');
    const approvalWorkflows = db.collection('approval_workflows');
    const riskAssessments = db.collection('risk_assessments');
    await transactions.insertMany([{ transactionId: 'a', referenceNumber: 'TX.A', amountMinor: 100, riskLevel: 'High' }, { transactionId: 'b', referenceNumber: 'TX-B', amountMinor: 200, riskLevel: 'High' }]);
    await approvalWorkflows.insertMany(['a', 'b', 'missing'].map(transactionId => ({ transactionId, status: 'Pending', currentStage: 1, requiredStages: [{ stageNumber: 1, requiredRole: 'Manager' }], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' })));
    await riskAssessments.insertMany(['a', 'b'].map(transactionId => ({ transactionId, riskLevel: 'High', riskScore: 80, assessedAt: '2026-01-01T00:00:00.000Z' })));
    const queries = createRiskQueries({ transactions, approvalWorkflows, riskAssessments });
    const first = await queries.listWorkflows({ queue: 'true', role: 'Manager', riskLevel: 'High', sort: 'amount', pageSize: 1 });
    assert.equal(first.pagination.total, 2);
    assert.equal(first.data[0].transactionId, 'b');
    assert.equal((await queries.listWorkflows({ search: 'TX.' })).data[0].transactionId, 'a');
    assert.equal((await queries.listWorkflows({ maxAmount: 0 })).data[0].transaction, null);
    assert.equal((await queries.listAssessments({ search: 'TX.' })).pagination.total, 1);
  } finally { await db.dropDatabase(); await client.close(); }
});
