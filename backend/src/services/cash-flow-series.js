// Report population is already filtered and ownership-scoped by reporting.js.
// A completed internal transfer contributes both an inflow and an outflow when
// both accounts are in scope. Never sum across currency codes.
const wire = n => n <= BigInt(Number.MAX_SAFE_INTEGER) && n >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(n) : n.toString();
export function cashFlowSeries(rows, scope) {
  const buckets=new Map();
  for(const row of rows) {
    if(row.status!=='Completed')continue;
    const timestamp=Date.parse(row.processedAt||row.createdAt);
    if(!Number.isFinite(timestamp))continue;
    const month=new Date(timestamp).toISOString().slice(0,7),currency=row.currency;
    const key=JSON.stringify([month,currency]);
    const bucket=buckets.get(key)||{month,currency,inflowsMinor:0n,outflowsMinor:0n};
    const amount=BigInt(row.amountMinor);
    if(!scope||scope.has(row.destinationAccountId))bucket.inflowsMinor+=amount;
    if(!scope||scope.has(row.sourceAccountId))bucket.outflowsMinor+=amount;
    buckets.set(key,bucket);
  }
  return [...buckets.values()].sort((a,b)=>a.currency.localeCompare(b.currency)||a.month.localeCompare(b.month)).map(({month,currency,inflowsMinor,outflowsMinor})=>({month,currency,inflowsMinor:wire(inflowsMinor),outflowsMinor:wire(outflowsMinor),netCashFlowMinor:wire(inflowsMinor-outflowsMinor)}));
}
