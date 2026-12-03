// Runner step: encrypt a file, upload it to every slot account, report to the Worker. Secrets never printed.
import fs from 'fs'; import crypto from 'crypto';
import { CHUNK, encryptChunk, encSize } from './crypt.mjs';
import * as mf from './mf.mjs';
const [, , W, job, inp, ct = 'video/mp4'] = process.argv;
const { slot, title, secret, q } = JSON.parse(fs.readFileSync(process.env.SLOTFILE, 'utf8'));
const raw = crypto.randomBytes(32), nonce = crypto.randomBytes(8);
const size = fs.statSync(inp).size, out = `/tmp/enc-${q}.bin`;
{ const fd = fs.openSync(inp, 'r'), od = fs.openSync(out, 'w'), buf = Buffer.alloc(CHUNK); let i = 0, pos = 0, n;
  const h = crypto.createHash('sha256');
  while (pos < size) { n = fs.readSync(fd, buf, 0, CHUNK, pos); const c = await encryptChunk(raw, nonce, i++, buf.subarray(0, n)); fs.writeSync(od, c); h.update(c); pos += n; }
  fs.closeSync(fd); fs.closeSync(od); var hash = h.digest('hex'); }
const esize = fs.statSync(out).size; if (esize !== encSize(size)) throw new Error('size mismatch');
const fd = fs.openSync(out, 'r');
const src = { size: esize, hash, read: async (o, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, o); return b; } };
// Unique filename per upload: MediaFire keeps a duplicate as name(2).bin on re-upload,
// which would leave the record pointing at the wrong file.
const name = `${title}-${q}-${crypto.randomBytes(3).toString('hex')}.bin`; const copies = []; const LINKS = +(process.env.ONE_LINKS || 20);
for (const s of slot) { let ok = false;
  for (let t = 0; t < 3 && !ok; t++) { try {
    const qk = await mf.upload(s.tok, s.folder, name, src);
    // Each get_links call returns a different direct link and every link has its own
    // transfer quota, so we store a list and let the Worker rotate through it.
    const dls = [];
    for (let k = 0; k < LINKS; k++) { try { const l = await mf.links(s.tok, qk); if (l && !dls.includes(l)) dls.push(l); } catch (e) {} }
    copies.push({ a: s.a, qk, dl: dls[0] || '', dls }); ok = true;
  } catch (e) { console.log('upload retry', s.a, String(e.message).slice(0, 80)); } }
}
fs.closeSync(fd); fs.unlinkSync(out);
if (!copies.length) throw new Error('no copy uploaded');
const r = await fetch(`${W}/commit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job, secret, q, size, key: raw.toString('hex'), nonce: nonce.toString('hex'), ct, copies }) });
const body = await r.text(); console.log('commit', r.status, 'copies', copies.length, 'quality', q, body.slice(0, 200));
if (!r.ok) throw new Error('commit failed ' + r.status + ' ' + body.slice(0, 160));
