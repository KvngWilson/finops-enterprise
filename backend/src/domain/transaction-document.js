import { fields, str, fail } from '../domain.js';
export function validateDocument(body) {
  fields(body, ['name', 'content', 'slot']);
  const name = str(body.name, 'name', 100);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9 _.-]*\.txt$/i.test(name)) fail(400, 'INVALID_DOCUMENT', 'Use a plain-text .txt filename');
  if (typeof body.content !== 'string' || !body.content.trim() || Buffer.byteLength(body.content, 'utf8') > 16384 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body.content)) fail(400, 'INVALID_DOCUMENT', 'Use nonempty UTF-8 text up to 16 KiB');
  if (!Number.isInteger(body.slot) || body.slot < 1 || body.slot > 10) fail(400, 'INVALID_DOCUMENT', 'Attachment slot must be 1–10');
  return {name, content: body.content, slot: body.slot};
}
