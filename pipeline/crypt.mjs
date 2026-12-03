// Shared chunked AES-GCM. Works in Node 18+ and Cloudflare Workers (WebCrypto only).
export const CHUNK = 1048576, TAG = 16, ECHUNK = CHUNK + TAG;
const subtle = globalThis.crypto.subtle;
export const encSize = (n) => Math.floor(n / CHUNK) * ECHUNK + (n % CHUNK ? (n % CHUNK) + TAG : 0);
async function key(raw) { return subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
function iv(nonce, i) { const b = new Uint8Array(12); b.set(nonce.subarray(0, 8)); new DataView(b.buffer).setUint32(8, i); return b; }
export async function encryptChunk(raw, nonce, i, plain) {
  return new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: iv(nonce, i) }, await key(raw), plain));
}
export async function decryptChunk(raw, nonce, i, ct) {
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: iv(nonce, i) }, await key(raw), ct));
}
// Map plaintext range [start,end] (inclusive) to encrypted fetch range.
export function plan(start, end, plainSize) {
  const c0 = Math.floor(start / CHUNK), c1 = Math.floor(end / CHUNK);
  const eStart = c0 * ECHUNK;
  const lastPlain = Math.min((c1 + 1) * CHUNK, plainSize);
  const eEnd = c1 * ECHUNK + (lastPlain - c1 * CHUNK) + TAG - 1;
  return { c0, c1, eStart, eEnd };
}
// Stream-decrypt an encrypted byte stream covering chunks c0..c1, emit plaintext [start,end].
export function decryptStream(body, raw, nonce, start, end, plainSize) {
  const { c0 } = plan(start, end, plainSize);
  let idx = c0, parts = [], have = 0, out = 0; const reader = body.getReader(); const want = end - start + 1;
  const take = (n) => { const o = new Uint8Array(n); let p = 0; while (p < n) { const h = parts[0]; const k = Math.min(h.length, n - p); o.set(h.subarray(0, k), p); p += k; if (k === h.length) parts.shift(); else parts[0] = h.subarray(k); } have -= n; return o; };
  return new ReadableStream({
    async pull(ctrl) {
      while (true) {
        const isLast = (idx + 1) * CHUNK >= plainSize;
        const need = isLast ? (plainSize - idx * CHUNK) + TAG : ECHUNK;
        if (have >= need) {
          const pt = await decryptChunk(raw, nonce, idx, take(need));
          let a = 0, b = pt.length; if (idx === c0) a = start - c0 * CHUNK;
          const remaining = want - out; if (b - a > remaining) b = a + remaining;
          ctrl.enqueue(pt.subarray(a, b)); out += b - a; idx++;
          if (out >= want) { ctrl.close(); reader.cancel().catch(() => {}); }
          return;
        }
        const { done, value } = await reader.read();
        if (done) { if (out >= want) return ctrl.close(); return ctrl.error(new Error('short body')); }
        parts.push(value); have += value.length;
      }
    },
    cancel() { reader.cancel().catch(() => {}); },
  });
}
