"use client";
import { useEffect, useState } from 'react';
import { requestJson, secureFetch } from '../auth/client';
type Attachment = {slot:number;name:string;bytes:number;createdAt:string};
export function TransactionDocuments({transactionId, writable}:{transactionId:string;writable:boolean}) {
  const [rows,setRows]=useState<Attachment[]>([]), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const url=`/api/v1/transactions/${encodeURIComponent(transactionId)}/documents`;
  useEffect(()=>{const c=new AbortController();setRows([]);setError('');requestJson<{data:Attachment[]}>(url,{signal:c.signal}).then(r=>setRows(r.data)).catch(e=>{if(!c.signal.aborted)setError(String(e.message));});return()=>c.abort();},[url]);
  async function upload(file:File) {
    setBusy(true);setError('');
    try {
      if(file.size>16384 || !/\.txt$/i.test(file.name)) throw Error('Choose a .txt file up to 16 KiB');
      const slot=Array.from({length:10},(_,i)=>i+1).find(n=>!rows.some(r=>r.slot===n));
      if(!slot) throw Error('All 10 attachment slots are occupied');
      const content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const r=await requestJson<{data:Attachment}>(url,{method:'POST',body:JSON.stringify({name:file.name,content,slot})});setRows(old=>[...old,r.data].sort((a,b)=>a.slot-b.slot));
    } catch(e){setError(e instanceof Error?e.message:'Upload failed');} finally {setBusy(false);}
  }
  async function download(row:Attachment) {
    try { const response=await secureFetch(`${url}/${row.slot}`); if(!response.ok) throw Error('Download failed'); const href=URL.createObjectURL(await response.blob()); const a=document.createElement('a');a.href=href;a.download=row.name;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000); } catch(e){setError(e instanceof Error?e.message:'Download failed');}
  }
  return <section className="panel"><h3>Supporting documents</h3><p>Immutable plain-text evidence attached after transaction creation (10 files, 16 KiB each).</p>{error&&<p role="alert">{error}</p>}{rows.map(row=><div key={row.slot}><button type="button" className="secondary" onClick={()=>void download(row)}>{row.name} ({row.bytes} bytes)</button></div>)}{writable&&<label>Attach text evidence<input type="file" accept=".txt,text/plain" disabled={busy||rows.length>=10} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);}}/></label>}</section>;
}
