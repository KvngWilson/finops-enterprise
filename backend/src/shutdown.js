// Allow active requests to finish, then release MongoDB resources; bound shutdown time.
export function createShutdown(server, client, { timeoutMs = 10000, exit = code => process.exit(code), log = entry => console.error(JSON.stringify(entry)) } = {}) {
  let stopping = false;
  return function shutdown() {
    if (stopping) return;
    stopping = true;
    let finished = false;
    const complete = code => {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      exit(code);
    };
    const deadline = setTimeout(() => {
      log({ event: 'shutdown.timeout' });
      server.closeAllConnections?.();
      complete(1);
    }, timeoutMs);
    server.close(async error => {
      try {
        await client.close();
        complete(error ? 1 : 0);
      } catch {
        log({ event: 'shutdown.database_close_failed' });
        complete(1);
      }
    });
  };
}
