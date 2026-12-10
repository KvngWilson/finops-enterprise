// Exact integer accumulation in minor currency units; never aggregate different currencies.
export function financialSummary(tx, ac, scope) {
  const out = {};
  const get = (c) =>
    (out[c] ??= {
      volume: 0,
      inflowsMinor: 0n,
      outflowsMinor: 0n,
      netCashFlowMinor: 0n,
      accountBalancesMinor: 0n,
    });
  for (const a of ac)
    get(a.currency).accountBalancesMinor += BigInt(a.balanceMinor);
  for (const t of tx) {
    const row = get(t.currency);
    row.volume++;
    if (t.status !== "Completed") continue;
    if (!scope || scope.has(t.destinationAccountId))
      row.inflowsMinor += BigInt(t.amountMinor);
    if (!scope || scope.has(t.sourceAccountId))
      row.outflowsMinor += BigInt(t.amountMinor);
  }
  for (const v of Object.values(out)) {
    v.netCashFlowMinor = v.inflowsMinor - v.outflowsMinor;
    for (const k of Object.keys(v))
      if (typeof v[k] === "bigint")
        v[k] =
          v[k] <= BigInt(Number.MAX_SAFE_INTEGER) &&
          v[k] >= BigInt(Number.MIN_SAFE_INTEGER)
            ? Number(v[k])
            : v[k].toString();
  }
  return out;
}
