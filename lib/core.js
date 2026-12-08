'use strict';
// Backend toko SMM (serverless, tanpa dependency). Dipakai oleh Vercel dan Netlify.
const crypto = require('crypto');

const ENDPOINT = 'https://fayupedia.id';
const INVOICE_TTL = 1800; // 30 menit
const QRIS_STATIC = '00020101021126570011ID.DANA.WWW011893600915302422282202090242228220303UMI51440014ID.CO.QRIS.WWW0215ID10265133170850303UMI5204737253033605802ID5920xchilmii importantes6011Kab. Ciamis61054621463045AAF';

const env = (k, d = '') => process.env[k] || d;
const ok = (data) => ({ code: 200, data });
const fail = (msg, code = 200) => ({ code, data: { status: false, msg } });

// ---------- Upstash Redis (REST) ----------
async function redis(...cmd) {
  const url = env('UPSTASH_REDIS_REST_URL') || env('KV_REST_API_URL');
  const token = env('UPSTASH_REDIS_REST_TOKEN') || env('KV_REST_API_TOKEN');
  if (!url || !token) throw new Error('Database belum dikonfigurasi.');
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(6000),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const getInv = async (id) => { const v = await redis('GET', 'inv:' + id); return v ? JSON.parse(v) : null; };
const saveInv = (row) => redis('SET', 'inv:' + row.inv, JSON.stringify(row), 'EX', 30 * 86400);
const invState = (row) => (row.state === 'pending' && Date.now() / 1000 > row.created + INVOICE_TTL ? 'expired' : row.state);

// ---------- Pengaturan Harga, Visibilitas & Branding (Redis) ----------
let priceCache = { t: 0, cfg: null };
function defaultCfg() {
  return {
    global_pct: parseFloat(env('MARKUP_PERCENT', '0')) || 0,
    global_flat: 0,
    overrides: {},
    hidden_cats: [],
    hidden_svcs: [],
    brand: {
      hero_title: 'xchilmii all store.',
      hero_sub: 'Suntik followers, likes & views all sosmed cepat & terpercaya.',
      card_title: '📱 Layanan Sosial Media',
      card_sub: 'Instagram, TikTok, YouTube, WhatsApp & Sosmed Lainnya',
      cs_wa: env('ADMIN_WA', '').replace(/[^0-9]/g, ''),
    },
  };
}

async function getPricingCfg() {
  if (priceCache.cfg && Date.now() - priceCache.t < 30000) return priceCache.cfg;
  const def = defaultCfg();
  try {
    const raw = await redis('GET', 'pricing:cfg');
    if (raw) {
      const parsed = JSON.parse(raw);
      const b = parsed.brand && typeof parsed.brand === 'object' ? parsed.brand : {};
      const cfg = {
        global_pct: Number(parsed.global_pct) || 0,
        global_flat: Number(parsed.global_flat) || 0,
        overrides: parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
        hidden_cats: Array.isArray(parsed.hidden_cats) ? parsed.hidden_cats.map(String) : [],
        hidden_svcs: Array.isArray(parsed.hidden_svcs) ? parsed.hidden_svcs.map(String) : [],
        brand: {
          hero_title: typeof b.hero_title === 'string' && b.hero_title.trim() ? b.hero_title.trim() : def.brand.hero_title,
          hero_sub: typeof b.hero_sub === 'string' && b.hero_sub.trim() ? b.hero_sub.trim() : def.brand.hero_sub,
          card_title: typeof b.card_title === 'string' && b.card_title.trim() ? b.card_title.trim() : def.brand.card_title,
          card_sub: typeof b.card_sub === 'string' && b.card_sub.trim() ? b.card_sub.trim() : def.brand.card_sub,
          cs_wa: typeof b.cs_wa === 'string' ? b.cs_wa.replace(/[^0-9]/g, '') : def.brand.cs_wa,
        },
      };
      priceCache = { t: Date.now(), cfg };
      return cfg;
    }
  } catch (e) { /* jika Redis belum siap, fallback ke defaultCfg */ }
  return def;
}

async function savePricingCfg(cfg) {
  const def = defaultCfg();
  const b = cfg.brand && typeof cfg.brand === 'object' ? cfg.brand : {};
  const clean = {
    global_pct: Number(cfg.global_pct) || 0,
    global_flat: Number(cfg.global_flat) || 0,
    overrides: {},
    hidden_cats: Array.isArray(cfg.hidden_cats) ? [...new Set(cfg.hidden_cats.map((x) => String(x).trim()).filter(Boolean))] : [],
    hidden_svcs: Array.isArray(cfg.hidden_svcs) ? [...new Set(cfg.hidden_svcs.map((x) => String(x).trim()).filter((x) => /^\d+$/.test(x)))] : [],
    brand: {
      hero_title: String(b.hero_title || def.brand.hero_title).trim().slice(0, 80),
      hero_sub: String(b.hero_sub || def.brand.hero_sub).trim().slice(0, 140),
      card_title: String(b.card_title || def.brand.card_title).trim().slice(0, 80),
      card_sub: String(b.card_sub || def.brand.card_sub).trim().slice(0, 140),
      cs_wa: String(b.cs_wa || '').replace(/[^0-9]/g, '').slice(0, 20),
    },
  };
  if (cfg.overrides && typeof cfg.overrides === 'object') {
    for (const [k, v] of Object.entries(cfg.overrides)) {
      if (!/^\d+$/.test(k) || !v || typeof v !== 'object') continue;
      const mode = ['pct', 'flat', 'fixed'].includes(v.mode) ? v.mode : 'pct';
      const val = Number(v.val);
      if (!Number.isFinite(val)) continue;
      clean.overrides[k] = { mode, val };
    }
  }
  await redis('SET', 'pricing:cfg', JSON.stringify(clean));
  priceCache = { t: Date.now(), cfg: clean };
  return clean;
}

const up = (x) => Math.ceil(x - 1e-9);

function calcSellPrice(svc, cfg) {
  const modal = Number(svc.price) || 0;
  const ov = cfg.overrides[String(svc.id)];
  if (ov) {
    if (ov.mode === 'fixed') return Math.max(1, up(ov.val));
    if (ov.mode === 'flat') return Math.max(1, up(modal + ov.val));
    if (ov.mode === 'pct') return Math.max(1, up((modal * (100 + ov.val)) / 100));
  }
  const withPct = (modal * (100 + cfg.global_pct)) / 100;
  return Math.max(1, up(withPct + cfg.global_flat));
}

function isServiceVisible(svc, cfg) {
  if (cfg.hidden_cats.includes(String(svc.category))) return false;
  if (cfg.hidden_svcs.includes(String(svc.id))) return false;
  return true;
}

// ---------- FayuPedia ----------
async function callApi(path, data) {
  const body = new URLSearchParams({ api_id: env('FAYU_API_ID', '321331'), api_key: env('FAYU_API_KEY'), ...data });
  try {
    const r = await fetch(ENDPOINT + path, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    return j && typeof j === 'object' ? j : { status: false, msg: 'Respon FayuPedia tidak valid.' };
  } catch (e) {
    return { status: false, msg: 'Server FayuPedia tidak merespon.' };
  }
}

let svcCache = { t: 0, data: null };
async function getServices(force = false) {
  if (!force && svcCache.data && Date.now() - svcCache.t < 300000) return svcCache.data;
  const r = await callApi('/api/services', {});
  if (r.status) svcCache = { t: Date.now(), data: r };
  return r;
}

// ---------- QRIS dinamis ----------
function crc16(s) {
  let crc = 0xffff;
  for (const ch of Buffer.from(s)) {
    crc ^= ch << 8;
    for (let j = 0; j < 8; j++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
function qrisDynamic(amount) {
  const staticQ = env('QRIS_STATIC', QRIS_STATIC);
  let p = staticQ.slice(0, -8).replace('010211', '010212');
  const a = String(amount);
  const pos = p.lastIndexOf('5802ID');
  p = p.slice(0, pos) + '54' + String(a.length).padStart(2, '0') + a + p.slice(pos) + '6304';
  return p + crc16(p);
}

// ---------- Notifikasi WhatsApp (Fonnte) ----------
async function notifyAdmin(text) {
  const token = env('FONNTE_TOKEN'), wa = env('ADMIN_WA');
  if (!token || !wa || wa.includes('xxx')) return;
  try {
    const fd = new FormData();
    fd.append('target', wa); fd.append('message', text); fd.append('countryCode', '62');
    await fetch('https://api.fonnte.com/send', { method: 'POST', headers: { Authorization: token }, body: fd, signal: AbortSignal.timeout(4000) });
  } catch (e) { /* notifikasi gagal tidak boleh mengganggu pembeli */ }
}

// ---------- Auth admin ----------
function isAdmin(headers) {
  const token = env('ADMIN_TOKEN'), given = headers['x-admin-token'] || '';
  if (!token || token === 'GANTI_TOKEN_ADMIN' || !given) return false;
  const h = (s) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(h(token), h(given));
}
const denied = async () => { await new Promise((r) => setTimeout(r, 400)); return fail('Tidak diizinkan.', 403); };

// ---------- Handler utama ----------
async function handle({ method, query, headers, body }) {
  const action = query.action || '';
  const post = method === 'POST';
  body = body && typeof body === 'object' ? body : {};
  try {
    if (action === 'services') {
      const [r, cfg] = await Promise.all([getServices(), getPricingCfg()]);
      if (r.status) {
        const visible = r.services
          .filter((s) => isServiceVisible(s, cfg))
          .map((s) => ({ ...s, price: calcSellPrice(s, cfg) }));
        return ok({ ...r, brand: cfg.brand, services: visible });
      }
      return ok(r);
    }

    if (action === 'checkout') {
      if (!post) return fail('Metode tidak valid.', 405);
      const sid = parseInt(body.service) || 0, target = String(body.target || '').trim(), qty = parseInt(body.quantity) || 0;
      const [r, cfg] = await Promise.all([getServices(), getPricingCfg()]);
      if (!r.status) return fail(r.msg || 'Layanan tidak tersedia.');
      const svc = r.services.find((s) => Number(s.id) === sid);
      if (!svc || !isServiceVisible(svc, cfg)) return fail('Layanan tidak ditemukan atau sedang dinonaktifkan.');
      if (!target || target.length > 500) return fail('Target tidak valid.');
      if (qty < svc.min || qty > svc.max) return fail(`Jumlah harus antara ${svc.min} dan ${svc.max}.`);
      const sellRate = calcSellPrice(svc, cfg);
      const base = Math.max(1, up((sellRate * qty) / 1000));
      const id = 'INV' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + crypto.randomBytes(3).toString('hex').toUpperCase();
      let code = 1 + crypto.randomInt(99), total = 0;
      for (let i = 0; i < 99; i++) {
        if ((await redis('SET', 'tot:' + (base + code), id, 'NX', 'EX', INVOICE_TTL)) === 'OK') { total = base + code; break; }
        code = (code % 99) + 1;
      }
      if (!total) return fail('Server sibuk, coba lagi.');
      const now = Math.floor(Date.now() / 1000);
      const row = { inv: id, service: Number(svc.id), service_name: svc.name, target, quantity: qty, total, state: 'pending', created: now, order_id: null, note: '' };
      await saveInv(row);
      await redis('ZADD', 'invs', now, id);
      await redis('ZREMRANGEBYSCORE', 'invs', 0, now - 30 * 86400);
      const site = env('SITE_URL') || 'https://' + (headers['x-forwarded-host'] || headers.host || 'domainanda.com');
      await notifyAdmin(`🔔 *Invoice baru*\n${id}\nLayanan: ${svc.name}\nTarget: ${target}\nJumlah: ${qty.toLocaleString('id-ID')}\nTotal: Rp ${total.toLocaleString('id-ID')}\n\nCek mutasi DANA lalu setujui di:\n${site}/admin.html`);
      return ok({ status: true, inv: id, total, service_name: svc.name, expires: now + INVOICE_TTL, qris: qrisDynamic(total) });
    }

    if (action === 'invoice') {
      const id = String(query.inv || '');
      if (!/^INV[0-9A-Z]+$/.test(id)) return fail('Invoice tidak valid.');
      const row = await getInv(id);
      if (!row) return fail('Invoice tidak ditemukan.');
      return ok({ status: true, state: invState(row), order_id: row.order_id, total: row.total, note: row.note });
    }

    if (action === 'status') {
      if (!post) return fail('Metode tidak valid.', 405);
      const ids = String(body.id || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (!ids.length || ids.length > 50) return fail('Masukkan 1-50 ID order (pisahkan dengan koma).');
      if (!ids.every((x) => /^\d+$/.test(x))) return fail('ID order tidak valid.');
      return ok(await callApi('/api/status', { id: ids.join(',') }));
    }

    // ---------- Admin Endpoints ----------
    if (action === 'admin_services') {
      if (!isAdmin(headers)) return denied();
      const force = query.refresh === '1';
      const [r, cfg] = await Promise.all([getServices(force), getPricingCfg()]);
      if (!r.status) return ok(r);
      const list = r.services.map((s) => ({
        ...s,
        modal: Number(s.price) || 0,
        sell: calcSellPrice(s, cfg),
      }));
      return ok({ status: true, pricing: cfg, services: list });
    }

    if (action === 'admin_pricing_save') {
      if (!isAdmin(headers)) return denied();
      if (!post) return fail('Metode tidak valid.', 405);
      const saved = await savePricingCfg(body);
      return ok({ status: true, msg: 'Pengaturan harga, visibilitas & branding disimpan.', pricing: saved });
    }

    if (action === 'admin_list') {
      if (!isAdmin(headers)) return denied();
      const ids = await redis('ZREVRANGE', 'invs', 0, 39);
      let rows = [];
      if (ids.length) rows = (await redis('MGET', ...ids.map((i) => 'inv:' + i))).filter(Boolean).map((v) => JSON.parse(v));
      return ok({ status: true, invoices: rows.map((r) => ({ ...r, state: invState(r) })) });
    }

    if (action === 'admin_approve' || action === 'admin_reject') {
      if (!isAdmin(headers)) return denied();
      if (!post) return fail('Metode tidak valid.', 405);
      const id = String(body.inv || '');
      if (!/^INV[0-9A-Z]+$/.test(id)) return fail('Invoice tidak valid.');
      if ((await redis('SET', 'lock:' + id, '1', 'NX', 'EX', 30)) !== 'OK') return fail('Invoice sedang diproses.');
      try {
        const row = await getInv(id);
        if (!row) return fail('Invoice tidak ditemukan.');
        if (row.state !== 'pending') return fail('Invoice sudah diproses.');
        if (action === 'admin_reject') {
          row.state = 'rejected'; row.note = 'Pembayaran tidak ditemukan.';
          await saveInv(row);
          return ok({ status: true, msg: 'Invoice ditolak.' });
        }
        const r = await callApi('/api/order', { service: row.service, target: row.target, quantity: row.quantity });
        if (!r.status) return fail(r.msg || 'Order gagal.');
        row.state = 'processing'; row.order_id = r.order || null;
        await saveInv(row);
        return ok({ status: true, msg: r.msg || 'Order dikirim.', order: row.order_id });
      } finally {
        await redis('DEL', 'lock:' + id);
      }
    }

    if (action === 'balance') {
      if (!isAdmin(headers)) return denied();
      return ok(await callApi('/api/balance', {}));
    }

    return fail('Action tidak dikenal.', 404);
  } catch (e) {
    console.error(e);
    return fail(e.message === 'Database belum dikonfigurasi.' ? e.message : 'Terjadi kesalahan server.', 500);
  }
}

module.exports = { handle, qrisDynamic };
