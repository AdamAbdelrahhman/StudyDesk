// StudyDesk account deletion: the server half.
//
// POST {action:'delete', idToken}
//   Removes everything this app keeps on the server for the signed-in user:
//     studydeskUsers/{uid}          the synced workspace (tasks, timetable,
//                                   curriculum, prefs, focus, catalogue)
//     sdPushSubs/{hash(endpoint)}   every daily-reminder subscription with that uid
//     sdResetCodes/{sha256('email:'+email)}  a pending password-reset code, if any
//   Answers {ok, deleted:{workspace, subscriptions, resetCode}}.
//
// The Firebase sign-in record itself is deleted by the app, from the user's own
// session (firebase deleteUser), after it re-proves the password or the Google
// account. That order matters: the app re-proves the account first, then asks
// this endpoint to erase the data, then deletes the sign-in record. If the last
// step failed after the data was gone the user would be locked out of an empty
// account, so the app never deletes data it cannot follow through on.
//
// Env: FIREBASE_SERVICE_ACCOUNT (service-account JSON), ALLOWED_ORIGIN.
const crypto = require('crypto');

const BUILD = 'account-1';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://adamabdelrahhman.github.io';
const COL_USERS = 'studydeskUsers';
const COL_SUBS = 'sdPushSubs';
const COL_CODES = 'sdResetCodes';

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
function sha(value) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }

/* ---------- Firebase service account + OAuth ---------- */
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
let tokenCache = { token: '', exp: 0 };
async function adminToken() {
  const sa = serviceAccount();
  if (!sa) return null;
  if (tokenCache.token && tokenCache.exp > now() + 60) return tokenCache.token;
  const iat = now();
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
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
function projectId() {
  const sa = serviceAccount();
  return (sa && sa.project_id) || 'studydesk-f1462';
}

/* ---------- Firestore over REST ---------- */
function docName(col, id) {
  return 'projects/' + projectId() + '/databases/(default)/documents/' + col + '/' + id;
}
function dec(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return { ts: v.timestampValue };
  if ('mapValue' in v) {
    const o = {}, f = (v.mapValue && v.mapValue.fields) || {};
    for (const k in f) o[k] = dec(f[k]);
    return o;
  }
  if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(dec);
  return null;
}
function fromFields(fields) { const o = {}; fields = fields || {}; for (const k in fields) o[k] = dec(fields[k]); return o; }
async function readDoc(name) {
  const r = await fetch('https://firestore.googleapis.com/v1/' + name, { headers: { Authorization: 'Bearer ' + await adminToken() } });
  if (r.status === 404) { await r.text(); return { exists: false, data: null }; }
  const text = await r.text();
  if (!r.ok) throw new Error('fs read ' + r.status + ' ' + text.slice(0, 120));
  const j = JSON.parse(text);
  return { exists: true, data: fromFields(j.fields) };
}
async function deleteDoc(name) {
  const r = await fetch('https://firestore.googleapis.com/v1/' + name, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + await adminToken() }
  });
  const text = await r.text();
  if (r.ok || r.status === 404) return true;
  throw new Error('fs delete ' + r.status + ' ' + text.slice(0, 120));
}
/* Every document in `col` whose `field` equals `value`, by document name. */
async function queryDocs(col, field, value) {
  const body = {
    structuredQuery: {
      from: [{ collectionId: col }],
      where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
      limit: 300
    }
  };
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + projectId() +
    '/databases/(default)/documents:runQuery', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + await adminToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await r.text();
  if (!r.ok) throw new Error('fs query ' + r.status + ' ' + text.slice(0, 140));
  const rows = JSON.parse(text);
  const out = [];
  for (const row of rows) if (row.document && row.document.name) out.push(row.document.name);
  return out;
}
async function verifyIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') return null;
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/projects/' + projectId() + '/accounts:lookup', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + await adminToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken })
  });
  if (!r.ok) { await r.text(); return null; }
  const j = await r.json();
  const u = (j.users || [])[0];
  return u ? { uid: u.localId, email: String(u.email || '').toLowerCase() } : null;
}
function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (real) return String(real);
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  return fwd.length ? fwd[fwd.length - 1] : 'unknown';
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;
  if (!allowedOrigin(origin)) return send(res, 403, { code: 'ORIGIN' });
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method === 'GET') return send(res, 200, { ready: !!serviceAccount(), build: BUILD, project: projectId() });
  if (req.method !== 'POST') return send(res, 405, { code: 'METHOD' });

  let body = {};
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch (e) { return send(res, 400, { code: 'BODY' }); }

  if (String(body.action || '') !== 'delete') return send(res, 400, { code: 'ACTION' });
  if (!serviceAccount()) return send(res, 503, { code: 'SETUP' });

  try {
    const user = await verifyIdToken(body.idToken);
    if (!user) return send(res, 401, { code: 'AUTH' });
    const uid = user.uid;

    // The synced workspace.
    let workspace = false;
    try {
      const doc = await readDoc(docName(COL_USERS, uid));
      workspace = doc.exists;
      await deleteDoc(docName(COL_USERS, uid));
    } catch (e) {
      return send(res, 500, { code: 'WORKSPACE' });
    }

    // Reminder subscriptions this account registered on any device.
    let subscriptions = 0;
    try {
      const names = await queryDocs(COL_SUBS, 'uid', uid);
      for (const name of names) {
        await deleteDoc(name);
        subscriptions++;
      }
    } catch (e) {
      return send(res, 500, { code: 'SUBSCRIPTIONS' });
    }

    // A password-reset code still waiting to be used.
    let resetCode = false;
    if (user.email) {
      try {
        const name = docName(COL_CODES, sha('email:' + user.email));
        const doc = await readDoc(name);
        resetCode = doc.exists;
        if (resetCode) await deleteDoc(name);
      } catch (e) { resetCode = false; }
    }

    return send(res, 200, { ok: true, build: BUILD, deleted: { workspace, subscriptions, resetCode } });
  } catch (e) {
    return send(res, 500, { code: 'FAILED' });
  }
};
