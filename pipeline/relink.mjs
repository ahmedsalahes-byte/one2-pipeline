// Runner step: mint a fresh set of direct links for one title+quality, hand them back to the Worker.
import fs from 'fs';
import * as mf from './mf.mjs';
const [, , W, job] = process.argv;
const LINKS = +(process.env.ONE_LINKS || 10);
const r = await fetch(W + '/slot/' + job);
if (!r.ok) { console.log('slot gone', r.status); process.exit(1); }
const slot = await r.json();
const links = [];
for (const s of slot.slot) {
  const dls = [];
  for (let k = 0; k < LINKS; k++) {
    try { const l = await mf.links(s.tok, s.qk); if (l && !dls.includes(l)) dls.push(l); } catch (e) { console.log('mint fail', s.a, String(e.message).slice(0, 60)); }
  }
  links.push({ a: s.a, dls });
  console.log('minted', dls.length, 'for', s.a);
}
const p = await fetch(W + '/api/relinkdone', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job, secret: slot.secret, links }) });
console.log('relink', p.status, await p.text());
