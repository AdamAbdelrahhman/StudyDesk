// StudyDesk password reset by 6-digit code.
//
// Three steps, one endpoint, no storage:
//   {action:'start',    email}              -> mails a 6-digit code, returns a signed ticket
//   {action:'verify',   ticket, code}       -> returns a signed reset token when the code is right
//   {action:'complete', reset, password}    -> sets the new Firebase password
//
// The code is never sent to the browser. The ticket carries only a keyed hash of
// the code, so it cannot be brute-forced offline, and it dies after 10 minutes.
// Codes and tickets are signed with RESET_SECRET (HMAC-SHA256).
//
// Env: BREVO_API_KEY, RESET_SECRET, FIREBASE_SERVICE_ACCOUNT (service-account JSON).
// Optional: ALLOWED_ORIGIN, BREVO_SENDER, BREVO_SENDER_NAME.
const crypto = require('crypto');

const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://adamabdelrahhman.github.io';
const BREVO_SENDER = process.env.BREVO_SENDER || 'adam.abdelrahman1909@gmail.com';
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'StudyDesk';
const CODE_TTL = 10 * 60;          // seconds a code stays good for
const RESET_TTL = 15 * 60;         // seconds a verified reset token stays good for
const MAX_TRIES = 6;               // wrong guesses per ticket
const RESEND_GAP = 45;             // seconds between code emails to one address
const HOUR = 60 * 60 * 1000;

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}
function allowedOrigin(origin) {
  if (!origin) return true;
  if (origin === ALLOWED_ORIGIN) return true;
  try {
    const u = new URL(origin);
    if (u.hostname === 'adamabdelrahhman.github.io') return true;
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (u.hostname.endsWith('.vercel.app')) return true;
  } catch (e) { return false; }
  return false;
}
function now() { return Math.floor(Date.now() / 1000); }
function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
function secret() {
  const s = process.env.RESET_SECRET;
  if (!s || s.length < 16) return null;
  return s;
}
function sign(payload) {
  const key = secret();
  if (!key) return null;
  const body = b64url(JSON.stringify(payload));
  const mac = b64url(crypto.createHmac('sha256', key).update(body).digest());
  return body + '.' + mac;
}
function unsign(token) {
  const key = secret();
  if (!key || typeof token !== 'string') return null;
  const i = token.indexOf('.');
  if (i < 1) return null;
  const body = token.slice(0, i), mac = token.slice(i + 1);
  const want = b64url(crypto.createHmac('sha256', key).update(body).digest());
  const a = Buffer.from(mac), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return JSON.parse(unb64url(body).toString('utf8')); } catch (e) { return null; }
}
function codeHash(code) {
  return crypto.createHmac('sha256', secret()).update('code:' + code).digest('hex');
}
function sameHash(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8'), y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function validEmail(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s.length < 5 || s.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return null;
  return s;
}

/* ---------- best-effort per-instance limits ---------- */
const buckets = new Map();
function overLimit(key, max, windowMs) {
  const t = Date.now();
  const hits = (buckets.get(key) || []).filter(x => t - x < windowMs);
  if (hits.length >= max) { buckets.set(key, hits); return true; }
  hits.push(t); buckets.set(key, hits);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.some(x => t - x < HOUR)) buckets.delete(k);
  }
  return false;
}

/* ---------- Firebase Admin (Identity Toolkit) over REST, no SDK ---------- */
let tokenCache = { token: '', exp: 0 };
function repairPem(key) {
  let k = String(key).replace(/\\n/g, '\n').replace(/\r/g, '').trim();
  if (k.indexOf('\n') !== -1) return k + (k.endsWith('\n') ? '' : '\n');
  const m = k.match(/-----BEGIN ([A-Z ]+)-----([\s\S]+?)-----END \1-----/);
  if (!m) return k;
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, '');
  const lines = body.match(/.{1,64}/g) || [];
  return '-----BEGIN ' + m[1] + '-----\n' + lines.join('\n') + '\n-----END ' + m[1] + '-----\n';
}
function serviceAccount() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) return null;
  let json = null;
  try { json = JSON.parse(raw); } catch (e) { json = null; }
  if (!json || !json.client_email || !json.private_key) {
    // Tolerate a key that was pasted without its newlines or its quotes.
    const email = (raw.match(/"?client_email"?\s*[:=]\s*"?([^",\s}]+@[^",\s}]+)"?/) || [])[1];
    const project = (raw.match(/"?project_id"?\s*[:=]\s*"?([^",\s}]+)"?/) || [])[1];
    const key = (raw.match(/"?private_key"?\s*[:=]\s*"([\s\S]+?)"\s*[,}]/) || [])[1];
    if (!email || !key) return null;
    json = { client_email: email, project_id: project, private_key: key };
  }
  json.private_key = repairPem(json.private_key);
  return json;
}
async function adminToken() {
  const sa = serviceAccount();
  if (!sa) return null;
  if (tokenCache.token && tokenCache.exp > now() + 60) return tokenCache.token;
  const iat = now();
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/userinfo.email',
    aud: 'https://oauth2.googleapis.com/token',
    iat, exp: iat + 3600
  }));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(header + '.' + claims);
  const assertion = header + '.' + claims + '.' + b64url(signer.sign(sa.private_key));
  const body = 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + encodeURIComponent(assertion);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body
  });
  if (!r.ok) throw new Error('token ' + r.status);
  const j = await r.json();
  tokenCache = { token: j.access_token, exp: now() + (j.expires_in || 3600) };
  return tokenCache.token;
}
async function projectId() {
  const sa = serviceAccount();
  if (!sa) return null;
  return sa.project_id || 'studydesk-f1462';
}
async function lookupUser(email) {
  const token = await adminToken();
  const project = await projectId();
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/projects/' + project + '/accounts:lookup', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: [email] })
  });
  if (!r.ok) throw new Error('lookup ' + r.status);
  const j = await r.json();
  const u = (j.users || [])[0];
  return u ? { localId: u.localId, email: u.email } : null;
}
async function setPassword(localId, password) {
  const token = await adminToken();
  const project = await projectId();
  const url = 'https://identitytoolkit.googleapis.com/v1/projects/' + project + '/accounts:update';
  const call = async (payload) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return r;
  };
  let r = await call({ localId, password, validSince: String(now()) });
  if (!r.ok) r = await call({ localId, password });
  if (!r.ok) throw new Error('update ' + r.status);
  return true;
}

/* ---------- Brevo ---------- */
function mailHtml(code, email) {
  const digits = String(code).split('').join('<span style="display:inline-block;width:34px"> </span>');
  return '<!doctype html><html><body style="margin:0;padding:0;background:#0d0b09">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d0b09;padding:28px 12px">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#15120e;border:1px solid #2b241a;border-radius:18px;padding:26px 22px;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">' +
    '<tr><td style="color:#d9b45f;font-size:12px;letter-spacing:.18em;text-transform:uppercase;padding-bottom:14px">StudyDesk</td></tr>' +
    '<tr><td style="color:#f4ede0;font-size:19px;font-weight:600;padding-bottom:6px">كود تغيير كلمة السر</td></tr>' +
    '<tr><td style="color:#a89e8c;font-size:13px;line-height:1.6;padding-bottom:18px">اكتب الكود ده في التطبيق عشان تحدد كلمة سر جديدة. الكود صالح ١٠ دقايق.</td></tr>' +
    '<tr><td align="center" style="padding:6px 0 18px"><div style="display:inline-block;background:#1d1811;border:1px solid #3a2f1f;border-radius:14px;padding:16px 10px;color:#f7e7bd;font-size:30px;font-weight:700;letter-spacing:.34em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">' + code + '</div></td></tr>' +
    '<tr><td style="color:#a89e8c;font-size:12.5px;line-height:1.6;padding-bottom:14px">Password reset code. Type it in StudyDesk within 10 minutes to choose a new password.</td></tr>' +
    '<tr><td style="color:#6f6656;font-size:11.5px;line-height:1.6;border-top:1px solid #2b241a;padding-top:14px">لو مش انت اللي طلبت الكود، تجاهل الإيميل ده وكلمة السر مش هتتغير.<br>If you did not ask for this, ignore it — your password stays as it is.</td></tr>' +
    '</table></td></tr></table></body></html>';
}
async function sendCode(email, code) {
  const key = process.env.BREVO_API_KEY;
  if (!key) throw new Error('no brevo key');
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: BREVO_SENDER_NAME, email: BREVO_SENDER },
      replyTo: { email: BREVO_SENDER, name: BREVO_SENDER_NAME },
      to: [{ email }],
      subject: 'StudyDesk: ' + code + ' كود تغيير كلمة السر',
      htmlContent: mailHtml(code, email),
      textContent: 'StudyDesk password reset code: ' + code + '\n\nكود تغيير كلمة السر: ' + code + '\n\nصالح ١٠ دقايق / valid for 10 minutes.'
    })
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error('brevo ' + r.status + ' ' + t.slice(0, 200));
  }
  return true;
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (!allowedOrigin(origin)) return send(res, 403, { code: 'ORIGIN' });
  res.setHeader('Access-Control-Allow-Origin', origin || ALLOWED_ORIGIN);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method === 'GET') {
    return send(res, 200, {
      ready: !!(process.env.BREVO_API_KEY && secret() && serviceAccount()),
      brevo: !!process.env.BREVO_API_KEY,
      secret: !!secret(),
      firebase: !!serviceAccount()
    });
  }
  if (req.method !== 'POST') return send(res, 405, { code: 'METHOD' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const action = String(body.action || '');
  const ip = String(req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();

  try {
    if (action === 'start') {
      const email = validEmail(body.email);
      if (!email) return send(res, 400, { code: 'EMAIL' });
      if (!process.env.BREVO_API_KEY || !secret()) return send(res, 503, { code: 'SETUP' });
      if (overLimit('start:ip:' + ip, 12, HOUR)) return send(res, 429, { code: 'SLOW' });
      if (overLimit('start:mail:' + email, 1, RESEND_GAP * 1000)) return send(res, 429, { code: 'WAIT', wait: RESEND_GAP });
      if (overLimit('start:hour:' + email, 6, HOUR)) return send(res, 429, { code: 'SLOW' });

      let user = null;
      if (serviceAccount()) {
        try { user = await lookupUser(email); } catch (e) { user = null; }
      }
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const exp = now() + CODE_TTL;
      const ticket = sign({ k: 'code', e: email, h: codeHash(code), exp, t: 0 });
      if (user) await sendCode(email, code);
      // No account: same shape, no email, so the endpoint never reveals which
      // addresses have accounts.
      return send(res, 200, { ok: true, ticket, ttl: CODE_TTL, sent: !!user });
    }

    if (action === 'verify') {
      const t = unsign(body.ticket);
      if (!t || t.k !== 'code') return send(res, 400, { code: 'TICKET' });
      if (t.exp < now()) return send(res, 400, { code: 'EXPIRED' });
      if (overLimit('verify:' + t.e, 20, CODE_TTL * 1000)) return send(res, 429, { code: 'SLOW' });
      const tries = Number(t.t || 0);
      if (tries >= MAX_TRIES) return send(res, 429, { code: 'TRIES' });
      const code = String(body.code || '').replace(/\D/g, '');
      if (code.length !== 6) return send(res, 400, { code: 'CODE' });
      if (!sameHash(codeHash(code), t.h)) {
        const next = sign({ k: 'code', e: t.e, h: t.h, exp: t.exp, t: tries + 1 });
        return send(res, 400, { code: 'BADCODE', ticket: next, left: Math.max(0, MAX_TRIES - tries - 1) });
      }
      return send(res, 200, { ok: true, reset: sign({ k: 'reset', e: t.e, exp: now() + RESET_TTL }), ttl: RESET_TTL });
    }

    if (action === 'complete') {
      const r = unsign(body.reset);
      if (!r || r.k !== 'reset') return send(res, 400, { code: 'TICKET' });
      if (r.exp < now()) return send(res, 400, { code: 'EXPIRED' });
      const password = String(body.password || '');
      if (password.length < 6 || password.length > 200) return send(res, 400, { code: 'WEAK' });
      if (!serviceAccount()) return send(res, 503, { code: 'SETUP' });
      if (overLimit('complete:' + r.e, 10, HOUR)) return send(res, 429, { code: 'SLOW' });
      const user = await lookupUser(r.e);
      if (!user) return send(res, 404, { code: 'NOUSER' });
      await setPassword(user.localId, password);
      return send(res, 200, { ok: true });
    }

    return send(res, 400, { code: 'ACTION' });
  } catch (e) {
    return send(res, 500, { code: 'SERVER', detail: String(e && e.message || e).slice(0, 160) });
  }
};
