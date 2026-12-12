import test from 'node:test';
import assert from 'node:assert/strict';
import {cashFlowSeries} from '../src/services/cash-flow-series.js';
test('cash-flow series counts completed movements only, isolates currencies, respects ownership and preserves exact sums',()=>{
 const row={status:'Completed',processedAt:'2026-03-01T00:00:00.000Z',createdAt:'2026-02-01T00:00:00.000Z',currency:'CAD',amountMinor:Number.MAX_SAFE_INTEGER,sourceAccountId:'a',destinationAccountId:'b'};
 const rows=[row,row,{...row,status:'Pending'},{...row,currency:'USD',amountMinor:50},{...row,processedAt:null,amountMinor:20}];
 const result=cashFlowSeries(rows,new Set(['b']));
 assert.deepEqual(result,[{month:'2026-02',currency:'CAD',inflowsMinor:20,outflowsMinor:0,netCashFlowMinor:20},{month:'2026-03',currency:'CAD',inflowsMinor:'18014398509481982',outflowsMinor:0,netCashFlowMinor:'18014398509481982'},{month:'2026-03',currency:'USD',inflowsMinor:50,outflowsMinor:0,netCashFlowMinor:50}]);
 assert.equal(cashFlowSeries([row],null)[0].netCashFlowMinor,0);
 assert.equal(cashFlowSeries([row],new Set(['a']))[0].netCashFlowMinor,-Number.MAX_SAFE_INTEGER);
});
