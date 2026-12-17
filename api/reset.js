// StudyDesk password reset by 6-digit code.
//
// Three steps, one endpoint:
//   {action:'start',    email}            -> mails a 6-digit code, returns a signed ticket
//   {action:'verify',   ticket, code}     -> returns a signed reset token when the code is right
//   {action:'complete', reset, password}  -> sets the new Firebase password
//
// Everything that has to hold under attack is kept server-side in Firestore:
//   sdResetCodes/{sha256(email)}   the one live code: keyed hash, expiry, wrong-guess
//                                  count, resend clock and hourly send/fail counters
//   sdResetTokens/{id}             a reset token, consumed once by an atomic write
//   sdResetLimits/{key}            sliding per-IP / per-address counters
// Writes use Firestore `commit` with an `updateTime` precondition, so a counter
// bump or a token consumption either lands atomically or loses and retries.
// The signed ticket carries no attempt count: it names the code it belongs to
// (`j`), and the count lives in Firestore, so replaying a ticket or asking for a
// new one cannot reset it.
//
// Env: BREVO_API_KEY, RESET_SECRET, FIREBASE_SERVICE_ACCOUNT (service-account JSON).
// Optional: ALLOWED_ORIGIN, BREVO_SENDER, BREVO_SENDER_NAME.
const crypto = require('crypto');

const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://adamabdelrahhman.github.io';
const BREVO_SENDER = process.env.BREVO_SENDER || 'adam.abdelrahman1909@gmail.com';
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'StudyDesk';
const CODE_TTL = 10 * 60;          // seconds a code stays good for
const RESET_TTL = 15 * 60;         // seconds a verified reset token stays good for
const MAX_TRIES = 6;               // wrong guesses allowed against one code
const RESEND_GAP = 45;             // seconds between code emails to one address
const SENDS_PER_HOUR = 6;          // code emails to one address per hour
const FAILS_PER_HOUR = 12;         // wrong guesses against one address per hour
const STARTS_PER_IP = 12;          // start calls per IP per hour
const COMPLETES_PER_HOUR = 10;     // complete calls per address per hour
const MIN_START_MS = 700;          // floor on start latency, so timing cannot tell
const HOUR = 60 * 60 * 1000;
const BUILD = 'reset-3';          // stamped on GET so a deploy can be confirmed live

const COL_CODES = 'sdResetCodes';
const COL_TOKENS = 'sdResetTokens';
const COL_LIMITS = 'sdResetLimits';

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
function waitMs(ms) { return new Promise(r => setTimeout(r, ms)); }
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
// Keyed, so a leaked database row cannot be brute-forced back to six digits.
function codeHash(email, code) {
  return crypto.createHmac('sha256', secret()).update('code:' + email + ':' + code).digest('hex');
}
function sha(value) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }
function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const x = Buffer.from(a, 'utf8'), y = Buffer.from(b, 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// TTL policies need a real Timestamp field; numeric expiry stays for the logic.
function tsVal(ms) { return { ts: new Date(ms).toISOString() }; }
const PURGE_MARGIN = 2 * 24 * 60 * 60 * 1000;
function newCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }
function validEmail(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s.length < 5 || s.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return null;
  return s;
}
function emailKey(email) { return sha('email:' + email); }

/* ---------- Firestore over REST: atomic, durable counters ---------- */
function fsProject() {
  const sa = serviceAccount();
  return (sa && sa.project_id) || 'studydesk-f1462';
}
function docName(col, id) {
  return 'projects/' + fsProject() + '/databases/(default)/documents/' + col + '/' + id;
}
function docUrl(name) { return 'https://firestore.googleapis.com/v1/' + name; }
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
  if (r.status === 404) { await r.text(); return { exists: false, data: null, updateTime: null }; }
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
// Read, decide, write. The write lands only if the document is still the version
// we read, so two racing requests cannot both pass a check or lose an increment.
// decide(currentData|null) -> { data } to write, { skip:true, ... } to stop, or null.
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
      return { data: { windowStart: t, count: 1, purgeAt: tsVal(t + HOUR + PURGE_MARGIN) } };
    }
    if (Number(cur.count || 0) >= max) return { skip: true, blocked: true };
    return { data: { windowStart: cur.windowStart, count: Number(cur.count || 0) + 1, purgeAt: cur.purgeAt || tsVal(t + HOUR + PURGE_MARGIN) } };
  });
  return !(res.out && res.out.blocked);
}
async function storeReady() {
  if (!serviceAccount() || !secret()) return false;
  try { await readDoc(docName(COL_LIMITS, 'ping')); return true; } catch (e) { return false; }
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
    scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/datastore',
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

/* ---------- the three steps ---------- */

// start: durable resend clock and hourly caps live on the code document, so a
// cold start or a second instance sees the same limits.
async function startStep(email, ip) {
  const began = Date.now();
  if (!(await underLimit('start:ip:' + sha(ip), STARTS_PER_IP, HOUR))) {
    return { status: 429, body: { code: 'SLOW' } };
  }
  const name = docName(COL_CODES, emailKey(email));
  const code = newCode();
  const exp = now() + CODE_TTL;
  const issue = crypto.randomBytes(9).toString('hex');
  const res = await docTx(name, (cur) => {
    const t = Date.now();
    const c = cur || {};
    const sentAt = Number(c.sentAt || 0);
    if (sentAt && t - sentAt < RESEND_GAP * 1000) {
      return { skip: true, wait: Math.max(1, Math.ceil((RESEND_GAP * 1000 - (t - sentAt)) / 1000)) };
    }
    const windowStart = Number(c.sendWindow || 0);
    const fresh = !windowStart || t - windowStart >= HOUR;
    const sends = fresh ? 1 : Number(c.sends || 0) + 1;
    if (!fresh && sends > SENDS_PER_HOUR) return { skip: true, slow: true };
    return {
      data: {
        codeHash: codeHash(email, code),
        exp,
        issue,
        tries: 0,
        used: false,
        sentAt: t,
        sendWindow: fresh ? t : windowStart,
        sends,
        purgeAt: tsVal(exp * 1000 + PURGE_MARGIN),
        failWindow: Number(c.failWindow || 0),
        fails: Number(c.fails || 0),
        createdAt: Number(c.createdAt || t)
      }
    };
  });
  if (res.out && res.out.wait) return { status: 429, body: { code: 'WAIT', wait: res.out.wait } };
  if (res.out && res.out.slow) return { status: 429, body: { code: 'SLOW' } };

  let user = null;
  try { user = await lookupUser(email); } catch (e) { user = null; }
  if (user) { try { await sendCode(email, code); } catch (e) { /* never report which path ran */ } }
  const left = MIN_START_MS - (Date.now() - began);
  if (left > 0) await waitMs(left);
  // Same body for an address with an account and one without.
  return { status: 200, body: { ok: true, ticket: sign({ k: 'code', e: email, j: issue, exp }), ttl: CODE_TTL } };
}

// verify: the wrong-guess count is read, bumped and enforced in Firestore, so a
// replayed ticket, a second instance or a redeploy all see the same count.
async function verifyStep(ticket, rawCode) {
  const t = unsign(ticket);
  if (!t || t.k !== 'code' || !t.e) return { status: 400, body: { code: 'TICKET' } };
  if (Number(t.exp || 0) < now()) return { status: 400, body: { code: 'EXPIRED' } };
  const code = String(rawCode || '').replace(/\D/g, '');
  if (code.length !== 6) return { status: 400, body: { code: 'CODE' } };
  const email = t.e;
  const name = docName(COL_CODES, emailKey(email));
  const tokenId = crypto.randomBytes(24).toString('hex');
  let outcome = null;

  const res = await docTx(name, (cur) => {
    const t2 = Date.now();
    if (!cur) return { skip: true, reason: 'EXPIRED' };
    if (typeof cur.codeHash !== 'string' || cur.codeHash.length < 32) return { skip: true, reason: 'EXPIRED' };
    if (cur.issue !== t.j) return { skip: true, reason: 'EXPIRED' };
    if (Number(cur.exp || 0) < now()) return { skip: true, reason: 'EXPIRED' };
    if (cur.used) return { skip: true, reason: 'EXPIRED' };
    const windowStart = Number(cur.failWindow || 0);
    const fresh = !windowStart || t2 - windowStart >= HOUR;
    const fails = fresh ? 0 : Number(cur.fails || 0);
    if (fails >= FAILS_PER_HOUR) return { skip: true, reason: 'SLOW' };
    const tries = Number(cur.tries || 0);
    if (tries >= MAX_TRIES) return { skip: true, reason: 'TRIES', left: 0 };
    const hit = sameHash(codeHash(email, code), cur.codeHash);
    const next = {
      codeHash: cur.codeHash, exp: cur.exp, issue: cur.issue, sentAt: cur.sentAt,
      sendWindow: cur.sendWindow, sends: cur.sends, createdAt: cur.createdAt,
      tries: tries + 1,
      used: hit ? true : false,
      purgeAt: cur.purgeAt || tsVal(Number(cur.exp || now()) * 1000 + PURGE_MARGIN),
      failWindow: fresh ? t2 : windowStart,
      fails: hit ? fails : fails + 1
    };
    if (hit) outcome = 'OK';
    else outcome = { left: MAX_TRIES - tries - 1 };
    return { data: next };
  });

  const reason = res.out && res.out.reason;
  if (reason === 'EXPIRED') return { status: 400, body: { code: 'EXPIRED' } };
  if (reason === 'SLOW') return { status: 429, body: { code: 'SLOW' } };
  if (reason === 'TRIES') return { status: 429, body: { code: 'TRIES' } };
  if (outcome !== 'OK') {
    const left = (outcome && outcome.left) || 0;
    return { status: 400, body: { code: 'BADCODE', ticket, left: Math.max(0, left) } };
  }

  await docTx(docName(COL_TOKENS, tokenId), () => ({
    data: { exp: now() + RESET_TTL, used: false, eh: emailKey(email), createdAt: Date.now(), purgeAt: tsVal((now() + RESET_TTL) * 1000 + PURGE_MARGIN) }
  }));
  return { status: 200, body: { ok: true, reset: sign({ k: 'reset', e: email, j: tokenId, exp: now() + RESET_TTL }), ttl: RESET_TTL } };
}

// complete: the token is consumed by an atomic precondition write, so a replayed
// reset token cannot set a second password.
async function completeStep(resetToken, password) {
  const r = unsign(resetToken);
  if (!r || r.k !== 'reset' || !r.e || !r.j) return { status: 400, body: { code: 'TICKET' } };
  if (Number(r.exp || 0) < now()) return { status: 400, body: { code: 'EXPIRED' } };
  const pw = String(password || '');
  if (pw.length < 6 || pw.length > 200) return { status: 400, body: { code: 'WEAK' } };
  if (!serviceAccount()) return { status: 503, body: { code: 'SETUP' } };
  if (!(await underLimit('complete:' + emailKey(r.e), COMPLETES_PER_HOUR, HOUR))) {
    return { status: 429, body: { code: 'SLOW' } };
  }
  const name = docName(COL_TOKENS, r.j);
  const res = await docTx(name, (cur) => {
    if (!cur) return { skip: true, reason: 'TICKET' };
    if (cur.used) return { skip: true, reason: 'TICKET' };
    if (Number(cur.exp || 0) < now()) return { skip: true, reason: 'EXPIRED' };
    return { data: { exp: cur.exp, used: true, eh: cur.eh, createdAt: cur.createdAt, usedAt: Date.now() } };
  });
  const reason = res.out && res.out.reason;
  if (reason === 'EXPIRED') return { status: 400, body: { code: 'EXPIRED' } };
  if (reason) return { status: 400, body: { code: 'TICKET' } };

  const user = await lookupUser(r.e);
  if (!user) return { status: 404, body: { code: 'NOUSER' } };
  await setPassword(user.localId, pw);
  // Retire the code that opened this token.
  try {
    await docTx(docName(COL_CODES, emailKey(r.e)), (cur) => {
      if (!cur) return null;
      return { data: Object.assign({}, cur, { used: true, tries: MAX_TRIES }) };
    });
  } catch (e) { /* the token is already spent; this is cleanup only */ }
  return { status: 200, body: { ok: true } };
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
    const store = await storeReady();
    return send(res, 200, {
      ready: !!(process.env.BREVO_API_KEY && secret() && serviceAccount() && store),
      brevo: !!process.env.BREVO_API_KEY,
      secret: !!secret(),
      firebase: !!serviceAccount(),
      store,
      build: BUILD
    });
  }
  if (req.method !== 'POST') return send(res, 405, { code: 'METHOD' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const action = String(body.action || '');
  const hops = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  const ip = String(req.headers['x-real-ip'] || hops[hops.length - 1] || 'unknown').trim();

  try {
    if (action === 'start') {
      const email = validEmail(body.email);
      if (!email) return send(res, 400, { code: 'EMAIL' });
      if (!process.env.BREVO_API_KEY || !secret() || !serviceAccount()) return send(res, 503, { code: 'SETUP' });
      const out = await startStep(email, ip);
      return send(res, out.status, out.body);
    }
    if (action === 'verify') {
      if (!secret() || !serviceAccount()) return send(res, 503, { code: 'SETUP' });
      const out = await verifyStep(body.ticket, body.code);
      return send(res, out.status, out.body);
    }
    if (action === 'complete') {
      if (!secret() || !serviceAccount()) return send(res, 503, { code: 'SETUP' });
      const out = await completeStep(body.reset, body.password);
      return send(res, out.status, out.body);
    }
    return send(res, 400, { code: 'ACTION' });
  } catch (e) {
    const status = e && e.busy ? 503 : 500;
    return send(res, status, { code: 'SERVER', detail: String(e && e.message || e).slice(0, 160) });
  }
};
