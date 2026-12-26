// Shared gate for the StudyDesk server endpoints: who is calling, how often,
// and the response headers every endpoint should send.
//
// Why this file exists: api/chat.js and api/photo.js used to trust any caller
// that did not send an Origin header, and their only rate limit lived in one
// function instance's memory, so a script could spend the Gemini quota and a
// cold start reset the count. Both now ask this module first.
//
// Rules of the road:
//   - a signed-in student is counted against their uid (generous),
//   - a guest is counted against their IP (tight, but still works),
//   - counters live in Firestore so every instance sees the same numbers,
//   - if Firestore is unreachable the request is allowed and logged rather than
//     breaking the app for a student; the per-instance burst bucket still runs.
//
// Env: FIREBASE_SERVICE_ACCOUNT (service-account JSON), ALLOWED_ORIGIN.

const crypto = require('crypto');

const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://adamabdelrahhman.github.io';
const COL_LIMITS = 'sdAiLimits';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PURGE_MARGIN = 2 * DAY;

// Per hour / per day. A signed-in student typing in the tutor all evening stays
// well inside these; a guest can still try the app before signing up.
const CAPS = {
  chat: { userHour: 100, userDay: 300, guestHour: 12, guestDay: 30 },
  photo: { userHour: 40, userDay: 120, guestHour: 5, guestDay: 12 }
};

function now() { return Math.floor(Date.now() / 1000); }
function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function waitMs(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ---------- response helpers ---------- */

// Headers GitHub Pages cannot send (it sets none of them) and that Vercel's
// config block does not cover when a function answers first.
function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
}

// The exact origin only. The old check accepted any *.vercel.app host, which
// anyone can register, so a page there could call these endpoints.
function allowedOrigin(origin) {
  if (!origin) return true;                      // no browser context; identity still gates the call
  if (origin === ALLOWED_ORIGIN) return true;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;  // local dev
  } catch (e) { return false; }
  return false;
}

function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (real) return String(real);
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  return fwd.length ? fwd[fwd.length - 1] : 'unknown';
}

/* ---------- Firebase service account + OAuth (no SDK) ---------- */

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
    const email = (raw.match(/"?client_email"?\s*[:=]\s*"?([^",\s}]+@[^",\s}]+)"?/) || [])[1];
    const project = (raw.match(/"?project_id"?\s*[:=]\s*"?([^",\s}]+)"?/) || [])[1];
    const key = (raw.match(/"?private_key"?\s*[:=]\s*"([\s\S]+?)"\s*[,}]/) || [])[1];
    if (!email || !key) return null;
    json = { client_email: email, project_id: project, private_key: key };
  }
  json.private_key = repairPem(json.private_key);
  return json;
}

function fsProject() {
  const sa = serviceAccount();
  return (sa && sa.project_id) || 'studydesk-f1462';
}

let tokenCache = { token: '', exp: 0 };
async function adminToken() {
  const sa = serviceAccount();
  if (!sa) return null;
  if (tokenCache.token && tokenCache.exp > now() + 60) return tokenCache.token;
  const iat = now();
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat, exp: iat + 3600
  }));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(header + '.' + claims);
  const assertion = header + '.' + claims + '.' + b64url(signer.sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + encodeURIComponent(assertion)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('admin token ' + r.status);
  tokenCache = { token: j.access_token, exp: now() + (j.expires_in || 3600) };
  return tokenCache.token;
}

// Returns {uid, email} for a real ID token, or null. Same call the account
// endpoint already uses.
async function verifyIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4096) return null;
  const token = await adminToken();
  if (!token) return null;
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/projects/' + fsProject() + '/accounts:lookup', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken })
  });
  if (!r.ok) { await r.text().catch(() => ''); return null; }
  const j = await r.json().catch(() => ({}));
  const u = (j.users || [])[0];
  return u ? { uid: u.localId, email: String(u.email || '').toLowerCase() } : null;
}

/* ---------- Firestore over REST: durable counters ---------- */

function docName(col, id) {
  return 'projects/' + fsProject() + '/databases/(default)/documents/' + col + '/' + id;
}
function docUrl(name) { return 'https://firestore.googleapis.com/v1/' + name; }
function tsVal(ms) { return { ts: new Date(ms).toISOString() }; }
function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'object' && v.ts) return { timestampValue: v.ts };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
}
function dec(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return { ts: v.timestampValue };
  return null;
}
function toFields(obj) { const f = {}; for (const k in obj) f[k] = enc(obj[k]); return f; }
function fromFields(fields) { const o = {}; fields = fields || {}; for (const k in fields) o[k] = dec(fields[k]); return o; }

async function readDoc(name) {
  const r = await fetch(docUrl(name), { headers: { Authorization: 'Bearer ' + await adminToken() } });
  if (r.status === 404) { await r.text().catch(() => ''); return { exists: false, data: null, updateTime: null }; }
  const text = await r.text();
  if (!r.ok) throw new Error('fs read ' + r.status + ' ' + text.slice(0, 120));
  const j = JSON.parse(text);
  return { exists: true, data: fromFields(j.fields), updateTime: j.updateTime };
}

async function commitWrites(writes) {
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + fsProject() +
    '/databases/(default)/documents:commit', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + await adminToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes })
  });
  const text = await r.text();
  if (r.ok) return true;
  const e = new Error('fs commit ' + r.status + ' ' + text.slice(0, 160));
  e.conflict = r.status === 409 || /ABORTED|FAILED_PRECONDITION|already exists|precondition/i.test(text);
  throw e;
}

// Read, decide, write. The write lands only if the document is still the
// version we read, so two racing requests cannot both pass a check or lose an
// increment. decide(currentData|null) -> { data } to write, { skip:true } to stop.
async function docTx(name, decide) {
  for (let i = 0; i < 6; i++) {
    const cur = await readDoc(name);
    const out = decide(cur.exists ? cur.data : null);
    if (!out || out.skip) return { data: cur.exists ? cur.data : null, out: out || null };
    const write = { update: { name, fields: toFields(out.data) } };
    write.currentDocument = cur.exists ? { updateTime: cur.updateTime } : { exists: false };
    try {
      await commitWrites([write]);
      return { data: out.data, out };
    } catch (e) {
      if (!e.conflict) throw e;
      await waitMs(15 + Math.floor(Math.random() * 70));
    }
  }
  const e = new Error('store busy');
  e.busy = true;
  throw e;
}

// Sliding window counter. Returns false when the caller is over the limit.
async function underLimit(key, max, windowMs) {
  const name = docName(COL_LIMITS, key);
  const res = await docTx(name, (cur) => {
    const t = Date.now();
    if (!cur || typeof cur.windowStart !== 'number' || t - cur.windowStart >= windowMs) {
      return { data: { windowStart: t, count: 1, purgeAt: tsVal(t + windowMs + PURGE_MARGIN) } };
    }
    if (Number(cur.count || 0) >= max) return { skip: true, blocked: true };
    return { data: { windowStart: cur.windowStart, count: Number(cur.count || 0) + 1, purgeAt: cur.purgeAt || tsVal(t + windowMs + PURGE_MARGIN) } };
  });
  return !(res.out && res.out.blocked);
}

/* ---------- the gate the endpoints call ---------- */

// {kind:'user', uid, ip} | {kind:'guest', ip} | {kind:'invalid', ip}
async function identify(req, body) {
  const ip = clientIp(req);
  const token = body && typeof body.idToken === 'string' ? body.idToken : '';
  if (!token) return { kind: 'guest', ip };
  let user = null;
  try { user = await verifyIdToken(token); } catch (e) { user = null; }
  if (!user) return { kind: 'invalid', ip };
  return { kind: 'user', uid: user.uid, email: user.email, ip };
}

// Returns {ok:true, identity, degraded?} or {ok:false, status, body}.
async function aiGate(req, body, kind) {
  const caps = CAPS[kind] || CAPS.chat;
  const identity = await identify(req, body);
  if (identity.kind === 'invalid') {
    // A stale token on a device that just signed out: the client retries once
    // without it and lands on the guest cap.
    return { ok: false, status: 401, body: { code: 'AUTH', error: 'الجلسة انتهت، سجّل الدخول تاني.' } };
  }
  const who = identity.kind === 'user' ? 'u:' + identity.uid : 'ip:' + identity.ip;
  try {
    if (identity.kind === 'user') {
      if (!(await underLimit(kind + ':h:' + who, caps.userHour, HOUR))) return over(kind, HOUR);
      if (!(await underLimit(kind + ':d:' + who, caps.userDay, DAY))) return over(kind, DAY);
    } else {
      if (!(await underLimit(kind + ':h:' + who, caps.guestHour, HOUR))) return over(kind, HOUR);
      if (!(await underLimit(kind + ':d:' + who, caps.guestDay, DAY))) return over(kind, DAY);
    }
  } catch (e) {
    // Firestore down: do not lock students out of their tutor. The endpoint's
    // own per-instance burst bucket still applies.
    console.warn('[gate] store unavailable', kind, e && e.message);
    return { ok: true, identity, degraded: true };
  }
  return { ok: true, identity };
}

function over(kind, windowMs) {
  const minutes = Math.round(windowMs / 60000);
  return {
    ok: false,
    status: 429,
    body: {
      code: 'RATE',
      error: 'وصلت لحد الاستخدام دلوقتي. جرب تاني بعد ' + (minutes >= 60 ? Math.round(minutes / 60) + ' ساعة' : minutes + ' دقيقة') + '، أو سجّل دخولك لو لسه بتستخدم كضيف.'
    }
  };
}

module.exports = {
  ALLOWED_ORIGIN,
  CAPS,
  allowedOrigin,
  clientIp,
  securityHeaders,
  identify,
  aiGate,
  verifyIdToken,
  underLimit,
  serviceAccount
};
