// Parker-D Quote Builder — Cloudflare Worker
// Serves the app and a small API backed by D1.
// Bindings (Worker > Settings): D1 database as DB; secret OFFICE_PIN.
const HTML = __HTML__;
const ICONS = __ICONS__;
const MANIFEST = __MANIFEST__;

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MAX = 1_800_000; // keep each quote under D1's 2 MB row limit
const S = v => String(v == null ? '' : v);
function same(a, b) { a = S(a); b = S(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function b64(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function body(req) { const t = await req.text(); if (t.length > MAX) throw new Error('too_large'); return JSON.parse(t || '{}'); }
function row(q, now) { return [S(q.id), S(q.number), S(q.status || 'draft'), S(q.origin || 'office'), S(q.customer && q.customer.name).slice(0, 200), now, JSON.stringify(q)]; }

async function api(req, env, url) {
  const p = url.pathname, m = req.method;
  const authed = !!env.OFFICE_PIN && same(req.headers.get('x-pin'), env.OFFICE_PIN);
  if (p === '/api/ping') {
    let db = false; if (env.DB) { try { await env.DB.prepare('SELECT 1 FROM quotes LIMIT 1').all(); db = true; } catch (e) { db = false; } }
    return json({ ok: true, db, pinSet: !!env.OFFICE_PIN, authed, now: Date.now() });
  }
  if (!env.DB) return json({ error: 'no_db' }, 503);

  // Public: website self-quote submissions
  if (p === '/api/requests' && m === 'POST') {
    let q; try { q = await body(req); } catch (e) { return json({ error: 'bad_request' }, 400); }
    const c = q && q.customer || {};
    if (!S(c.name).trim() || !(S(c.phone).trim() || S(c.email).trim())) return json({ error: 'need_contact' }, 400);
    if (!q.map || !Array.isArray(q.map.lines) || !q.map.lines.length || !q.fence) return json({ error: 'need_drawing' }, 400);
    const now = Date.now();
    const id = 'w' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    const number = 'PD-W' + now.toString(36).toUpperCase().slice(-6);
    Object.assign(q, { id, number, origin: 'self', status: 'submitted', submittedAt: new Date(now).toISOString(), updatedAt: now, sample: false, paid: 0, paidAt: '', signature: '', signer: '', markup: undefined });
    await env.DB.prepare('INSERT INTO quotes (id,number,status,origin,customer,updated_at,deleted,data) VALUES (?,?,?,?,?,?,0,?)').bind(...row(q, now)).run();
    return json({ ok: true, id, number });
  }

  if (!authed) { await sleep(400); return json({ error: env.OFFICE_PIN ? 'bad_pin' : 'pin_not_set' }, 401); }

  if (p === '/api/quotes' && m === 'GET') {
    const since = +url.searchParams.get('since') || 0;
    const r = await env.DB.prepare('SELECT id,updated_at,deleted,data FROM quotes WHERE updated_at > ? ORDER BY updated_at').bind(since).all();
    return json({ now: Date.now(), quotes: (r.results || []).map(x => x.deleted ? { id: x.id, deleted: true, updatedAt: x.updated_at } : JSON.parse(x.data)) });
  }
  const mq = p.match(/^\/api\/quotes\/([\w-]{1,80})$/);
  if (mq && m === 'PUT') {
    let q; try { q = await body(req); } catch (e) { return json({ error: e.message === 'too_large' ? 'too_large' : 'bad_request' }, 413); }
    if (S(q.id) !== mq[1]) return json({ error: 'id_mismatch' }, 400);
    const cur = await env.DB.prepare('SELECT updated_at,data FROM quotes WHERE id=?').bind(mq[1]).first();
    const ts = +q.updatedAt || Date.now();
    if (cur && cur.updated_at > ts) return json({ error: 'stale', quote: JSON.parse(cur.data) }, 409);
    q.updatedAt = ts;
    await env.DB.prepare('INSERT INTO quotes (id,number,status,origin,customer,updated_at,deleted,data) VALUES (?,?,?,?,?,?,0,?) ON CONFLICT(id) DO UPDATE SET number=excluded.number,status=excluded.status,origin=excluded.origin,customer=excluded.customer,updated_at=excluded.updated_at,deleted=0,data=excluded.data').bind(...row(q, ts)).run();
    return json({ ok: true, updatedAt: ts });
  }
  if (mq && m === 'DELETE') {
    const now = Date.now();
    await env.DB.prepare("UPDATE quotes SET deleted=1, updated_at=?, data='{}' WHERE id=?").bind(now, mq[1]).run();
    return json({ ok: true, updatedAt: now });
  }
  if (p === '/api/pdf' && m === 'POST') {
    if (!env.PDFS) return json({ error: 'no_storage' }, 503);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 20_000_000) return json({ error: 'bad_pdf' }, 400);
    const head = new Uint8Array(buf, 0, 5); if (String.fromCharCode(...head) !== '%PDF-') return json({ error: 'bad_pdf' }, 400);
    const number = S(url.searchParams.get('n')).replace(/[^\w-]/g, '').slice(0, 40) || 'proposal';
    const rnd = crypto.getRandomValues(new Uint8Array(18)); const token = btoa(String.fromCharCode(...rnd)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await env.PDFS.put('pdf:' + token, buf, { expirationTtl: 60 * 60 * 24 * 180, metadata: { number, at: Date.now() } });
    return json({ ok: true, url: `${url.origin}/p/${token}/Parker-D-Proposal-${number}.pdf` });
  }
  if (p === '/api/settings' && m === 'GET') {
    const r = await env.DB.prepare('SELECT updated_at,data FROM settings WHERE key=?').bind('pricebook').first();
    return json(r ? { updatedAt: r.updated_at, PB: JSON.parse(r.data) } : { updatedAt: 0, PB: null });
  }
  if (p === '/api/settings' && m === 'PUT') {
    let o; try { o = await body(req); } catch (e) { return json({ error: 'bad_request' }, 400); }
    const ts = +o.updatedAt || Date.now();
    await env.DB.prepare('INSERT INTO settings (key,updated_at,data) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET updated_at=excluded.updated_at,data=excluded.data WHERE excluded.updated_at >= settings.updated_at').bind('pricebook', ts, JSON.stringify(o.PB || {})).run();
    return json({ ok: true, updatedAt: ts });
  }
  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, env, url);
    } catch (e) { return json({ error: 'server_error', detail: S(e && e.message).slice(0, 200) }, 500); }
    const pm = url.pathname.match(/^\/p\/([\w-]{20,40})(?:\/[\w.-]*)?$/);
    if (pm) {
      const r = env.PDFS ? await env.PDFS.getWithMetadata('pdf:' + pm[1], { type: 'arrayBuffer' }) : null;
      if (!r || !r.value) return new Response('<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>Parker-D Fence Co.</title><body style="font:18px system-ui;padding:32px;color:#17211b"><h1 style="color:#1f4d34">Parker-D Fence Co.</h1><p>This proposal link has expired or is not valid. Please call or text 704-864-7173 and we will send a fresh copy.</p></body>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
      const n = (r.metadata && r.metadata.number) || 'proposal';
      return new Response(r.value, { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="Parker-D-Proposal-${n}.pdf"`, 'cache-control': 'private, max-age=3600', 'x-robots-tag': 'noindex' } });
    }
    const ic = url.pathname.match(/^\/icon-(180|192|512)\.png$/);
    if (ic) return new Response(b64(ICONS[ic[1]]), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
    if (url.pathname === '/manifest.webmanifest') return new Response(MANIFEST, { headers: { 'content-type': 'application/manifest+json' } });
    return new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin' } });
  }
};
