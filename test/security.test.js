#!/usr/bin/env node
/* Local proof for the security changes. No network, no deploy:
 *
 *   node test/security.test.js
 *
 * It stubs Google's OAuth, Identity Toolkit, Firestore and Gemini endpoints, so
 * the real handlers run end to end against a fake cloud, and the assertions are
 * the behaviour we care about: who gets in, who gets cut off, and what a failure
 * is allowed to tell the browser.
 */
const assert = require('assert');
const crypto = require('crypto');
const path = require('path');

/* ---------- a throwaway service account so the JWT signing path runs ---------- */
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  project_id: 'studydesk-test',
  client_email: 'test@studydesk-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
});
process.env.GEMINI_API_KEY = 'test-key';
delete process.env.ALLOWED_ORIGIN;

/* ---------- a fake cloud ---------- */
const docs = new Map();      // name -> { fields, updateTime }
let version = 0;
let geminiReply = { ok: true, status: 200, json: { candidates: [{ content: { parts: [{ text: '{"reply":"ok"}' }] } }] } };
let photoReply = { ok: true, status: 200, json: { candidates: [{ content: { parts: [{ text: 'not json at all' }] } }] } };

function jsonResponse(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text),
    clone() { return jsonResponse(status, body); }
  };
}

global.fetch = async function (url, init) {
  const u = String(url);
  const body = init && init.body ? String(init.body) : '';

  if (u.startsWith('https://oauth2.googleapis.com/token')) {
    return jsonResponse(200, { access_token: 'admin-token', expires_in: 3600 });
  }
  if (u.includes('identitytoolkit.googleapis.com') && u.endsWith('/accounts:lookup')) {
    const token = (JSON.parse(body).idToken || '');
    if (token === 'good-token') return jsonResponse(200, { users: [{ localId: 'uid-A', email: 'a@example.com' }] });
    return jsonResponse(400, { error: { message: 'INVALID_ID_TOKEN' } });
  }
  if (u.includes('firestore.googleapis.com') && u.includes(':commit')) {
    const writes = JSON.parse(body).writes || [];
    for (const w of writes) {
      const name = w.update.name;
      const cur = docs.get(name);
      const pre = w.currentDocument || {};
      if (pre.exists === false && cur) return jsonResponse(409, { error: { status: 'FAILED_PRECONDITION' } });
      if (pre.updateTime && (!cur || cur.updateTime !== pre.updateTime)) {
        return jsonResponse(409, { error: { status: 'ABORTED' } });
      }
      docs.set(name, { fields: w.update.fields, updateTime: 'v' + (++version) });
    }
    return jsonResponse(200, {});
  }
  if (u.includes('firestore.googleapis.com')) {
    const name = decodeURIComponent(u.replace('https://firestore.googleapis.com/v1/', ''));
    const doc = docs.get(name);
    if (!doc) return jsonResponse(404, { error: { status: 'NOT_FOUND' } });
    return jsonResponse(200, { fields: doc.fields, updateTime: doc.updateTime });
  }
  if (u.includes('generativelanguage.googleapis.com')) {
    return u.includes('/photo') || (init && /image|jpeg|base64/i.test(body) && body.length > 2000)
      ? photoReply
      : geminiReply;
  }
  throw new Error('unexpected fetch: ' + u);
};

/* ---------- fake req/res ---------- */
function makeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; return this; },
    status(code) { this.statusCode = code; return this; },
    end(payload) { if (payload !== undefined) this.body = payload; return this; }
  };
  return res;
}
function makeReq({ origin, body, ip }) {
  return {
    method: 'POST',
    headers: Object.assign(
      { 'content-type': 'application/json' },
      origin ? { origin } : {},
      { 'x-forwarded-for': ip || '203.0.113.9' }
    ),
    body: body === undefined ? '' : JSON.stringify(body)
  };
}
function parse(res) { try { return JSON.parse(res.body); } catch (e) { return null; } }

const SITE = 'https://adamabdelrahhman.github.io';
const results = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { results.push(['pass', name]); },
    (e) => { results.push(['FAIL', name + ' -> ' + (e && e.message)]); }
  );
}

(async function run() {
  const chat = require(path.join(__dirname, '..', 'api', 'chat.js'));
  const photo = require(path.join(__dirname, '..', 'api', 'photo.js'));
  const gate = require(path.join(__dirname, '..', 'lib', 'security.js'));

  /* ---- origin rules ---- */
  await check('exact site origin allowed', () => assert.strictEqual(gate.allowedOrigin(SITE), true));
  await check('a random *.vercel.app origin is refused', () => assert.strictEqual(gate.allowedOrigin('https://evil.vercel.app'), false));
  await check('a look-alike host is refused', () => assert.strictEqual(gate.allowedOrigin('https://adamabdelrahhman.github.io.evil.com'), false));
  await check('localhost still allowed for dev', () => assert.strictEqual(gate.allowedOrigin('http://localhost:3000'), true));

  /* ---- chat gate ---- */
  await check('chat: a guest with no Origin header is let in once (the old bypass is now counted)', async () => {
    const res = makeRes();
    await chat(makeReq({ body: { message: 'hello' } }), res);
    assert.strictEqual(res.statusCode, 200);
    assert.ok(parse(res).notice === 'unknown_grade', 'expected the grade prompt, got ' + res.body);
    assert.ok([...docs.keys()].some(k => k.indexOf('chat:h:ip:203.0.113.9') !== -1), 'guest counter was not written');
  });

  await check('chat: a guest is cut off at the guest hourly cap', async () => {
    let last = null;
    for (let i = 0; i < 15; i++) {
      const res = makeRes();
      await chat(makeReq({ body: { message: 'hello' } }), res);
      last = res;
      if (res.statusCode === 429) break;
    }
    assert.strictEqual(last.statusCode, 429, 'guest was never rate limited');
    assert.strictEqual(parse(last).code, 'RATE');
  });

  await check('chat: a signed-in student is counted on their uid, not their IP', async () => {
    const res = makeRes();
    await chat(makeReq({ origin: SITE, body: { message: 'hello', idToken: 'good-token' } }), res);
    assert.strictEqual(res.statusCode, 200);
    assert.ok([...docs.keys()].some(k => k.indexOf('chat:h:u:uid-A') !== -1), 'uid counter was not written');
  });

  await check('chat: a stale or forged token is refused with 401 AUTH', async () => {
    const res = makeRes();
    await chat(makeReq({ origin: SITE, body: { message: 'hello', idToken: 'forged' } }), res);
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(parse(res).code, 'AUTH');
  });

  await check('chat: a foreign origin is refused before anything else', async () => {
    const res = makeRes();
    await chat(makeReq({ origin: 'https://evil.vercel.app', body: { message: 'hello' } }), res);
    assert.strictEqual(res.statusCode, 403);
  });

  await check('chat: security headers are on the answer', async () => {
    const res = makeRes();
    await chat(makeReq({ origin: SITE, body: { message: 'hello' } }), res);
    assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(res.headers['x-frame-options'], 'DENY');
    assert.strictEqual(res.headers['referrer-policy'], 'no-referrer');
  });

  /* ---- photo gate + leak ---- */
  await check('photo: a guest is cut off at the tighter photo cap (5 an hour)', async () => {
    let last = null;
    for (let i = 0; i < 8; i++) {
      const res = makeRes();
      await photo(makeReq({ origin: SITE, ip: '198.51.100.7', body: { image: 'AAAA', mimeType: 'image/jpeg' } }), res);
      last = res;
      if (res.statusCode === 429) break;
    }
    assert.strictEqual(last.statusCode, 429);
    assert.strictEqual(parse(last).code, 'RATE');
  });

  await check('photo: a failed read no longer ships debug output or the attempt trail', async () => {
    const res = makeRes();
    await photo(makeReq({ origin: SITE, ip: '198.51.100.8', body: { image: 'AAAA', mimeType: 'image/jpeg', idToken: 'good-token' } }), res);
    const body = parse(res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(body.notice, 'provider_busy');
    assert.ok(!('debug' in body), 'debug is still in the answer');
    assert.ok(!('trail' in body), 'trail is still in the answer');
    assert.ok(!('lastText' in body));
  });

  await check('photo: an unsupported type is refused', async () => {
    const res = makeRes();
    await photo(makeReq({ origin: SITE, ip: '198.51.100.9', body: { image: 'AAAA', mimeType: 'application/pdf', idToken: 'good-token' } }), res);
    assert.strictEqual(res.statusCode, 400);
  });

  /* ---- the client patch ---- */
  await check('client: the ID token is added to an AI call and a 401 AUTH is retried once as a guest', async () => {
    const calls = [];
    const win = {
      location: { href: 'https://adamabdelrahhman.github.io/StudyDesk/' },
      fetch: async (input, init) => {
        calls.push(JSON.parse(init.body));
        if (calls.length === 1) return { status: 401, clone: () => ({ json: async () => ({ code: 'AUTH' }) }) };
        return { status: 200, ok: true, json: async () => ({ reply: 'hi' }) };
      },
      SD_GET_ID_TOKEN: async () => 'good-token'
    };
    const src = require('fs').readFileSync(path.join(__dirname, '..', 'assets', 'security.js'), 'utf8');
    new Function('window', 'URL', 'Promise', src)(win, URL, Promise);
    const res = await win.fetch('https://studydesk-ai-zeta.vercel.app/api/chat', { method: 'POST', body: JSON.stringify({ message: 'hi' }) });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(calls[0].idToken, 'good-token');
    assert.strictEqual(calls[1].idToken, undefined, 'the retry must not carry the stale token');
    assert.strictEqual(calls[1].message, 'hi');
  });

  await check('client: a guest call and any other URL are left untouched', async () => {
    const calls = [];
    const win = {
      location: { href: 'https://adamabdelrahhman.github.io/StudyDesk/' },
      fetch: async (input, init) => { calls.push({ input, init }); return { status: 200, ok: true }; },
      SD_GET_ID_TOKEN: async () => null
    };
    const src = require('fs').readFileSync(path.join(__dirname, '..', 'assets', 'security.js'), 'utf8');
    new Function('window', 'URL', 'Promise', src)(win, URL, Promise);
    await win.fetch('https://studydesk-ai-zeta.vercel.app/api/chat', { method: 'POST', body: JSON.stringify({ message: 'hi' }) });
    await win.fetch('https://firestore.googleapis.com/v1/x', { method: 'POST', body: '{}' });
    assert.strictEqual(calls[0].init.body, JSON.stringify({ message: 'hi' }));
    assert.strictEqual(calls[1].init.body, '{}');
  });

  /* ---- report ---- */
  const failed = results.filter(r => r[0] !== 'pass');
  for (const [state, name] of results) console.log((state === 'pass' ? 'PASS  ' : 'FAIL  ') + name);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('harness error', e); process.exit(2); });
