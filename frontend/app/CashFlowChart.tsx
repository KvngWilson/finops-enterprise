"use client";
type Amount=number|string;
export type CashFlowPoint={month:string;currency:string;inflowsMinor:Amount;outflowsMinor:Amount;netCashFlowMinor:Amount};
export function formatMinor(value:Amount,currency:string){
  const n=BigInt(value), abs=n<0n?-n:n;
  return `${currency} ${n<0n?'-':''}${(abs/100n).toLocaleString('en-CA')}.${String(abs%100n).padStart(2,'0')}`;
}
export function CashFlowChart({rows}:{rows:CashFlowPoint[]}){
  const currencies=[...new Set(rows.map(r=>r.currency))];
  return <section className="panel"><h2>Monthly cash flow</h2><p>Completed transfers in the selected report, grouped by processing month (creation month for legacy records without a processing date). Currency totals are separate; transfers within the report scope count on both sides.</p>{!rows.length&&<p>No completed transfers in scope.</p>}{currencies.map(currency=>{
    const points=rows.filter(r=>r.currency===currency);
    const max=points.reduce((m,r)=>[BigInt(r.inflowsMinor),BigInt(r.outflowsMinor)].reduce((a,b)=>a>b?a:b,m),1n);
    const percent=(n:Amount)=>Number(BigInt(n)*10000n/max)/100;
    return <section key={currency}><h3>{currency}</h3><div className="tablewrap"><table aria-label={`${currency} monthly cash flow`}><thead><tr><th>Month</th><th>Inflows</th><th>Outflows</th><th>Net cash flow</th></tr></thead><tbody>{points.map(r=><tr key={r.month}><th scope="row">{r.month}</th><td><div aria-hidden="true" className="cash-flow-track"><div className="cash-flow-in" style={{width:`${percent(r.inflowsMinor)}%`}}/></div>{formatMinor(r.inflowsMinor,currency)}</td><td><div aria-hidden="true" className="cash-flow-track"><div className="cash-flow-out" style={{width:`${percent(r.outflowsMinor)}%`}}/></div>{formatMinor(r.outflowsMinor,currency)}</td><td>{formatMinor(r.netCashFlowMinor,currency)}</td></tr>)}</tbody></table></div></section>;
  })}</section>;
}
