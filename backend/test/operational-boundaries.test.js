import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { requestContext } from '../src/middleware/request-context.js';
import { createShutdown } from '../src/shutdown.js';

test('request correlation logs no credentials or request URL and emits once', () => {
  const entries = [], headers = {};
  const res = Object.assign(new EventEmitter(), { statusCode: 401, writableFinished: true, setHeader: (k, v) => headers[k] = v });
  let next = false;
  requestContext({ log: entry => entries.push(entry) })({ method: 'POST', path: '/private?token=secret', body: { password: 'secret' } }, res, () => next = true);
  res.emit('finish'); res.emit('close');
  assert.ok(next);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].requestId, headers['X-Request-ID']);
  assert.equal(entries[0].status, 401);
  assert.ok(!JSON.stringify(entries).includes('secret'));
});

test('shutdown waits for server and database once', async () => {
  let closes = 0, databaseCloses = 0;
  const result = await new Promise(resolve => {
    const shutdown = createShutdown({ close: cb => { closes++; setImmediate(cb); } }, { close: async () => { databaseCloses++; } }, { exit: resolve });
    shutdown(); shutdown();
  });
  assert.equal(result, 0);
  assert.equal(closes, 1);
  assert.equal(databaseCloses, 1);
});

test('shutdown deadline closes stalled connections and exits unsuccessfully', async () => {
  let forced = false;
  const result = await new Promise(resolve => createShutdown({ close() {}, closeAllConnections() { forced = true; } }, {}, { timeoutMs: 5, log() {}, exit: resolve })());
  assert.equal(result, 1);
  assert.ok(forced);
});
