import {afterEach,it,expect,vi} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
import {CashFlowChart,formatMinor} from '../app/CashFlowChart';
import {TwoFactorSettings} from '../app/auth/TwoFactorSettings';
import {operationCommand} from '../app/operations/api';
import type {Identity} from '../app/auth/client';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('formats exact money and keeps cash flow currencies separate',()=>{
 expect(formatMinor('18014398509481982','CAD')).toBe('CAD 180,143,985,094,819.82');
 render(<CashFlowChart rows={[{month:'2026-01',currency:'CAD',inflowsMinor:100,outflowsMinor:200,netCashFlowMinor:-100},{month:'2026-01',currency:'USD',inflowsMinor:50,outflowsMinor:0,netCashFlowMinor:50}]}/>);
 expect(within(screen.getByRole('table',{name:'CAD monthly cash flow'})).getByText('CAD -1.00')).toBeTruthy();
 expect(within(screen.getByRole('table',{name:'USD monthly cash flow'})).getAllByText('USD 0.50')).toHaveLength(2);
});
it('account edit submits only nickname and does not mutate financial fields',()=>{
 expect(operationCommand('accounts','edit',{nickname:'Operations',balanceMinor:'999',currency:'CAD'},'a')).toEqual({entity:'accounts',method:'PATCH',id:'a',body:{nickname:'Operations'}});
});
it('required MFA hides the self-disable action',async()=>{
 const user:Identity={id:'u',email:'u@example.com',firstName:'Test',lastName:'User',roles:['Customer'],permissions:[],linkedProviders:[],mfaEnabled:true,mfaRequired:true};
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({enabled:true,required:true,recoveryCodesRemaining:10,setupAvailable:true}),{status:200})));
 render(<TwoFactorSettings user={user}/>);
 expect(await screen.findByText(/required by your administrator/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:'Disable two-factor authentication'})).toBeNull();
});
