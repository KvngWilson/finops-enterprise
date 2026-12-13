import { createHash } from 'node:crypto';
import { db, transactions } from '../db.js';
import { id, fail } from '../domain.js';
import { validateDocument } from '../domain/transaction-document.js';
const documents = db.collection('transaction_documents');
const metadata = { _id:0, content:0 };
export function mountTransactionDocuments(r) {
  const load = async req => {
    const transactionId = id(req.params.id);
    if (!await transactions.findOne({transactionId}, {projection:{_id:1}})) fail(404,'NOT_FOUND','Transaction not found');
    return transactionId;
  };
  r.get('/transactions/:id/documents', async (req,res) => {
    const transactionId = await load(req);
    res.json({data:await documents.find({transactionId},{projection:metadata}).sort({slot:1}).limit(10).toArray()});
  });
  r.post('/transactions/:id/documents', async (req,res) => {
    const transactionId = await load(req);
    const input = validateDocument(req.body);
    const record = { ...input, transactionId, bytes:Buffer.byteLength(input.content,'utf8'), sha256:createHash('sha256').update(input.content).digest('hex'), uploadedBy:req.user.userId, createdAt:new Date().toISOString() };
    try { await documents.insertOne(record); } catch(e) { if(e.code===11000) fail(409,'DOCUMENT_SLOT_USED','Attachment slot is already occupied'); throw e; }
    const {content,_id,...data} = record;
    res.status(201).json({data});
  });
  r.get('/transactions/:id/documents/:slot', async (req,res) => {
    const transactionId = await load(req);
    const slot = Number(req.params.slot);
    if (!Number.isInteger(slot) || slot<1 || slot>10) fail(404,'NOT_FOUND','Attachment not found');
    const document = await documents.findOne({transactionId,slot});
    if (!document) fail(404,'NOT_FOUND','Attachment not found');
    res.set({'Content-Disposition':`attachment; filename="${document.name}"`, 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store'}).type('text/plain').send(document.content);
  });
}
