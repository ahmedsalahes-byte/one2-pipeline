// Runner step: encrypt a file, store it in the Telegram channel as parts, report to the Worker.
// Secrets never printed. Slot comes from the Worker's delete-on-read endpoint.
import fs from 'fs'; import crypto from 'crypto';
import { CHUNK, encryptChunk, encSize } from './crypt.mjs';
const [, , W, job, inp, ct = 'video/mp4'] = process.argv;
const slot = JSON.parse(fs.readFileSync(process.env.SLOTFILE, 'utf8'));
const { title, secret, q } = slot;
const raw = crypto.randomBytes(32), nonce = crypto.randomBytes(8);
const size = fs.statSync(inp).size, out = `/tmp/enc-${q}.bin`;
{ const fd = fs.openSync(inp, 'r'), od = fs.openSync(out, 'w'), buf = Buffer.alloc(CHUNK); let i = 0, pos = 0, n;
  const h = crypto.createHash('sha256');
  while (pos < size) { n = fs.readSync(fd, buf, 0, CHUNK, pos); const c = await encryptChunk(raw, nonce, i++, buf.subarray(0, n)); fs.writeSync(od, c); h.update(c); pos += n; }
  fs.closeSync(fd); fs.closeSync(od); var hash = h.digest('hex'); }
const esize = fs.statSync(out).size; if (esize !== encSize(size)) throw new Error('size mismatch');
const all = fs.readFileSync(out); fs.unlinkSync(out);
// Telegram bots upload at most 50 MB per file; parts stay well under it.
const PART = 18 * 1024 * 1024, parts = [];
for (let o = 0; o < all.length; o += PART) parts.push(all.subarray(o, Math.min(all.length, o + PART)));
const bots = slot.bots, chat = slot.chat, stored = [];
for (let k = 0; k < parts.length; k++) {
  let ok = false;
  for (let t = 0; t < 3 && !ok; t++) {
    const tok = bots[(k + t) % bots.length];
    try {
      const fd2 = new FormData();
      fd2.append('chat_id', chat);
      fd2.append('document', new Blob([parts[k]], { type: 'application/octet-stream' }), `${title}-${q}-${k}.bin`);
      const r = await fetch(`https://api.telegram.org/bot${tok}/sendDocument`, { method: 'POST', body: fd2 });
      const j = await r.json();
      if (!j.ok) throw new Error(j.description || 'send failed');
      stored.push({ id: j.result.document.file_id, n: j.result.document.file_size, b: (k + t) % bots.length, m: j.result.message_id });
      ok = true;
    } catch (e) { console.log('part retry', k, String(e.message).slice(0, 80)); await new Promise((r) => setTimeout(r, 3000)); }
  }
  if (!ok) throw new Error('part upload failed ' + k);
}
console.log('parts', stored.length, 'of', parts.length, 'encrypted', esize, 'plain', size);
const r = await fetch(`${W}/commit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job, secret, q, size, key: raw.toString('hex'), nonce: nonce.toString('hex'), ct, parts: stored, bots }) });
const body = await r.text(); console.log('commit', r.status, 'quality', q, body.slice(0, 200));
