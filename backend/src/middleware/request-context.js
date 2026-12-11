import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

// Generate correlation IDs locally; never include user-supplied URLs, headers or bodies.
export function requestContext({ log = entry => console.info(JSON.stringify(entry)) } = {}) {
  return (req, res, next) => {
    const requestId = randomUUID();
    const started = performance.now();
    res.setHeader('X-Request-ID', requestId);
    const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(req.method) ? req.method : 'OTHER';
    let emitted = false;
    const record = completed => {
      if (emitted) return;
      emitted = true;
      if (completed && req.path === '/api/v1/health' && res.statusCode === 200) return;
      log({ event: 'http.request', requestId, method, status: completed ? res.statusCode : null, completed, durationMs: Math.round(performance.now() - started) });
    };
    res.once('finish', () => record(true));
    res.once('close', () => record(res.writableFinished));
    next();
  };
}
