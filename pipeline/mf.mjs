// MediaFire client. Node 18+ and Workers. App key/ID are passed in, never logged.
const B = 'https://www.mediafire.com/api/1.5/';
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (u8) => hex(await crypto.subtle.digest('SHA-256', u8));
const sha1 = async (s) => hex(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)));
async function call(path, params, init) {
  const q = new URLSearchParams({ response_format: 'json', ...params });
  const r = await fetch(B + path + '?' + q, init);
  const j = await r.json();
  const x = j.response; if (x.result !== 'Success') throw new Error(path + ': ' + (x.message || x.result) + ' (' + (x.error || '') + ')');
  return x;
}
export async function login(email, password, appId, appKey) {
  const signature = await sha1(email + password + appId + appKey);
  const x = await call('user/get_session_token.php', { email, password, application_id: appId, signature });
  return x.session_token;
}
export async function info(tok) {
  const x = await call('user/get_info.php', { session_token: tok });
  const u = x.user_info; return { used: +u.used_storage_size, limit: +u.storage_limit, email: u.email };
}
export async function ensureFolder(tok, name) {
  const c = await call('folder/get_content.php', { session_token: tok, content_type: 'folders' });
  const f = (c.folder_content.folders || []).find((f) => f.name === name);
  if (f) return f.folderkey;
  const n = await call('folder/create.php', { session_token: tok, foldername: name, parent_key: 'myfiles' });
  return n.folder_key;
}
export const bufSrc = async (u8) => ({ size: u8.length, hash: await sha256(u8), read: async (o, n) => u8.subarray(o, o + n) });
export async function upload(tok, folderkey, filename, src) {
  if (src instanceof Uint8Array) src = await bufSrc(src);
  const size = src.size, hash = src.hash;
  const chk = await call('upload/check.php', { session_token: tok, filename, hash, size, resumable: 'yes', folder_key: folderkey });
  const ru = chk.resumable_upload; if (!ru) throw new Error('no resumable offered');
  const unit = +ru.unit_size, n = +ru.number_of_units;
  let key, last;
  for (let i = 0; i < n; i++) {
    const part = await src.read(i * unit, Math.min(unit, size - i * unit));
    const q = new URLSearchParams({ response_format: 'json', session_token: tok, folder_key: folderkey, filename });
    const r = await fetch('https://www.mediafire.com/api/1.5/upload/resumable.php?' + q, { method: 'POST', body: part, headers: { 'x-filesize': String(size), 'x-filehash': hash, 'x-unit-hash': await sha256(part), 'x-unit-id': String(i), 'x-unit-size': String(part.length), 'x-filename': filename, 'content-type': 'application/octet-stream' } });
    const j = (await r.json()).response; if (j.result !== 'Success') throw new Error('chunk ' + i + ': ' + (j.message || j.result));
    key = j.doupload.key; last = j.resumable_upload;
  }
  if (last.all_units_ready !== 'yes') throw new Error('units not ready');
  for (let t = 0; t < 60; t++) {
    const p = await call('upload/poll_upload.php', { session_token: tok, key });
    const d = p.doupload; if (d.quickkey) return d.quickkey;
    if (+d.result !== 0 && d.result !== '0') throw new Error('poll: ' + (d.description || d.result));
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('poll timeout');
}
export async function links(tok, quickkey) {
  const x = await call('file/get_links.php', { session_token: tok, quick_key: quickkey, link_type: 'direct_download' });
  const l = x.links[0]; return l.direct_download || l.normal_download;
}
export async function files(tok, folderkey) {
  const x = await call('folder/get_content.php', { session_token: tok, folder_key: folderkey, content_type: 'files' });
  return x.folder_content.files || [];
}
export async function remove(tok, quickkey) { return call('file/delete.php', { session_token: tok, quick_key: quickkey }); }
