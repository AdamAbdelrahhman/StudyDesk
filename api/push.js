// StudyDesk daily reminder: Web Push subscriptions, and the sender that fires them.
//
// POST bodies (JSON):
//   {action:'subscribe', idToken?, subscription:{endpoint,keys:{p256dh,auth}}, time:'07:30', tz, lang, plan?}
//   {action:'unsubscribe', idToken?, endpoint}
//   {action:'plan', idToken?, plan, lang?}     refresh the fallback plan snapshot
//   {action:'test', idToken?, endpoint?}       send one push right now
//   {action:'status', idToken?}                what the settings page shows
//   {action:'tick'}                            the scheduler calls this; sends what is due
// GET  -> health {ready, build, vapid, store}
//
// The VAPID private key and the Firebase service account never leave the server.
// Subscriptions live in Firestore (sdPushSubs) keyed by a hash of the endpoint,
// so re-subscribing the same device updates one row instead of piling up.
//
// Env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, FIREBASE_SERVICE_ACCOUNT
// Optional: VAPID_SUBJECT, ALLOWED_ORIGIN
const crypto = require('crypto');

let webpush = null;
try { webpush = require('web-push'); } catch (e) { webpush = null; }

const BUILD = 'push-2';
const COL_SUBS = 'sdPushSubs';
const COL_LIMITS = 'sdPushLimits';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://adamabdelrahhman.github.io';
const VAPID_PUBLIC = (process.env.VAPID_PUBLIC_KEY || '').trim();
const VAPID_PRIVATE = (process.env.VAPID_PRIVATE_KEY || '').trim();
const VAPID_SUBJECT = (process.env.VAPID_SUBJECT || 'mailto:adam.abdelrahman1909@gmail.com').trim();
const SEND_WINDOW_MIN = 120;      // a reminder more than two hours late is not sent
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
function waitMs(ms) { return new Promise(r => setTimeout(r, ms)); }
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
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/firebase.messaging',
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
  if ('mapValue' in v) {
    const o = {}, f = (v.mapValue && v.mapValue.fields) || {};
    for (const k in f) o[k] = dec(f[k]);
    return o;
  }
  if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(dec);
  return null;
}
function toFields(obj) { const f = {}; for (const k in obj) f[k] = enc(obj[k]); return f; }
function fromFields(fields) { const o = {}; fields = fields || {}; for (const k in fields) o[k] = dec(fields[k]); return o; }
async function readDoc(name) {
  const r = await fetch('https://firestore.googleapis.com/v1/' + name, { headers: { Authorization: 'Bearer ' + await adminToken() } });
  if (r.status === 404) { await r.text(); return { exists: false, data: null, updateTime: null }; }
  const text = await r.text();
  if (!r.ok) throw new Error('fs read ' + r.status + ' ' + text.slice(0, 120));
  const j = JSON.parse(text);
  return { exists: true, data: fromFields(j.fields), updateTime: j.updateTime };
}
async function listDocs(col, pageSize) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + projectId() + '/databases/(default)/documents/' +
    col + '?pageSize=' + (pageSize || 100);
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + await adminToken() } });
  const text = await r.text();
  if (!r.ok) throw new Error('fs list ' + r.status + ' ' + text.slice(0, 120));
  const j = JSON.parse(text);
  return (j.documents || []).map(d => ({ name: d.name, id: d.name.split('/').pop(), data: fromFields(d.fields) }));
}
async function commitWrites(writes) {
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + projectId() +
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
async function docTx(name, decide) {
  for (let i = 0; i < 5; i++) {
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
  throw new Error('store busy');
}
async function deleteDoc(name) {
  const r = await fetch('https://firestore.googleapis.com/v1/' + name, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + await adminToken() }
  });
  await r.text();
  return r.ok;
}
async function underLimit(key, max, windowMs) {
  const name = docName(COL_LIMITS, key);
  const res = await docTx(name, (cur) => {
    const t = Date.now();
    if (!cur || typeof cur.windowStart !== 'number' || t - cur.windowStart >= windowMs) {
      return { data: { windowStart: t, count: 1, purgeAt: { ts: new Date(t + windowMs + 2 * 24 * HOUR).toISOString() } } };
    }
    if (Number(cur.count || 0) >= max) return { skip: true, blocked: true };
    return { data: { windowStart: cur.windowStart, count: Number(cur.count || 0) + 1, purgeAt: cur.purgeAt || { ts: new Date(t + windowMs + 2 * 24 * HOUR).toISOString() } } };
  });
  return !(res.out && res.out.blocked);
}

/* ---------- who is asking ---------- */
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
  return u ? u.localId : null;
}
function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (real) return String(real);
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  return fwd.length ? fwd[fwd.length - 1] : 'unknown';
}

/* ---------- the plan the notification carries ---------- */
function localParts(tz) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date());
  } catch (e) {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date());
  }
  const get = k => (parts.find(p => p.type === k) || {}).value || '00';
  let hour = get('hour');
  if (hour === '24') hour = '00';
  return { date: get('year') + '-' + get('month') + '-' + get('day'), time: hour + ':' + get('minute') };
}
function minutesBetween(a, b) {
  const pa = String(a).split(':').map(Number), pb = String(b).split(':').map(Number);
  return (pb[0] * 60 + pb[1]) - (pa[0] * 60 + pa[1]);
}
function rawStore(userDoc, key) {
  try {
    const stores = userDoc && userDoc.stores;
    const entry = stores && stores[key];
    if (!entry || typeof entry.raw !== 'string') return null;
    return JSON.parse(entry.raw);
  } catch (e) { return null; }
}
function clip(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
function storedPlan(sub) {
  if (sub && sub.plan && typeof sub.plan === 'object') return sub.plan;
  try { return sub && sub.planJson ? JSON.parse(sub.planJson) : null; } catch (e) { return null; }
}
function buildMessage(sub, userDoc) {
  const snapshot = storedPlan(sub);
  const tz = sub.tz || 'Africa/Cairo';
  const today = localParts(tz).date;
  const ar = sub.lang === 'ar';
  const sched = rawStore(userDoc, 'schedule');
  let lessons = Array.isArray(sched) ? sched.filter(l => l && l.date === today) : [];
  lessons.sort((a, b) => (String(a.start) < String(b.start) ? -1 : 1));
  const taskList = rawStore(userDoc, 'tasks');
  const openTasks = Array.isArray(taskList) ? taskList.filter(t => t && !t.done).length : 0;

  let lines = [];
  let mins = 0;
  if (lessons.length) {
    lines = lessons.slice(0, 4).map(l => (String(l.start || '') + ' ' + String(l.title || l.subject || '')).trim());
    mins = lessons.reduce((a, l) => a + (Number(l.mins) || 0), 0);
  } else if (snapshot && snapshot.date === today && Array.isArray(snapshot.lines) && snapshot.lines.length) {
    lines = snapshot.lines.slice(0, 4).map(String);
    mins = Number(snapshot.mins) || 0;
  }
  const count = lessons.length || (snapshot && snapshot.date === today ? Number(snapshot.lessons) || 0 : 0);

  let title, body;
  if (lines.length) {
    title = ar
      ? 'خطة النهاردة · ' + count + ' حصص'
      : "Today's plan · " + count + (count === 1 ? ' lesson' : ' lessons');
    body = lines.join(' · ');
    if (mins) body += ' — ' + mins + (ar ? ' دقيقة' : ' min');
    if (openTasks) body += ' · ' + openTasks + (ar ? ' مهمة مفتوحة' : ' open tasks');
  } else if (openTasks) {
    title = ar ? 'يومك مستنيك' : 'Your day is waiting';
    body = ar
      ? openTasks + ' مهمة لسه مفتوحة. افتح ستادي ديسك وابدأ واحدة.'
      : openTasks + (openTasks === 1 ? ' task is' : ' tasks are') + ' still open. Open StudyDesk and start one.';
  } else {
    title = ar ? 'ستادي ديسك' : 'StudyDesk';
    body = ar
      ? 'مفيش حصص على جدولك النهاردة. افتح ستادي ديسك وظبّط يومك.'
      : 'Nothing on your timetable today. Open StudyDesk and plan the day.';
  }
  return {
    title: clip(title, 90),
    body: clip(body, 240),
    lang: ar ? 'ar' : 'en',
    dir: ar ? 'rtl' : 'ltr',
    url: './index.html',
    tag: 'studydesk-daily'
  };
}

/* ---------- sending ---------- */
function vapidReady() {
  return !!(webpush && VAPID_PUBLIC && VAPID_PRIVATE);
}
let vapidSet = false;
function ensureVapid() {
  if (!vapidReady()) throw new Error('push/setup');
  if (!vapidSet) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
    vapidSet = true;
  }
}
async function pushTo(sub, payload) {
  ensureVapid();
  const target = { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } };
  try {
    const r = await webpush.sendNotification(target, JSON.stringify(payload), { TTL: 3600, urgency: 'normal' });
    return { ok: true, status: r.statusCode };
  } catch (e) {
    const code = e && (e.statusCode || 0);
    return { ok: false, status: code, gone: code === 404 || code === 410, error: String((e && e.message) || e).slice(0, 160) };
  }
}

/* ---------- FCM (the Android app) ----------
   A WebView cannot subscribe to Web Push, so the installed app registers an FCM
   token instead and the channel it asks for decides the notification sound. */
async function fcmSend(token, payload, channelId) {
  try {
    const access = await adminToken();
    if (!access) return { ok: false, status: 0, error: 'no-service-account' };
    const r = await fetch('https://fcm.googleapis.com/v1/projects/' + projectId() + '/messages:send', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: payload.title, body: payload.body },
          data: {
            url: String(payload.url || './index.html'),
            lang: String(payload.lang || 'en'),
            dir: String(payload.dir || 'ltr'),
            tag: String(payload.tag || 'studydesk')
          },
          android: {
            priority: 'HIGH',
            notification: {
              channel_id: String(channelId || 'studydesk_default'),
              sound: 'default',
              tag: String(payload.tag || 'studydesk'),
              icon: 'ic_launcher'
            }
          }
        }
      })
    });
    const text = await r.text();
    if (r.ok) return { ok: true, status: r.status };
    let gone = false;
    try { const j = JSON.parse(text); const e = (j.error && j.error.details || []).map(d => d.errorCode || ''); gone = e.indexOf('UNREGISTERED') >= 0 || e.indexOf('INVALID_ARGUMENT') >= 0; } catch (x) {}
    return { ok: false, status: r.status, gone, error: text.slice(0, 160) };
  } catch (e) {
    return { ok: false, status: 0, error: String((e && e.message) || e).slice(0, 160) };
  }
}
function deliver(sub, payload) {
  if (sub.kind === 'fcm') {
    if (!sub.token) return Promise.resolve({ ok: false, status: 0, gone: true, error: 'no-token' });
    return fcmSend(sub.token, payload, sub.sound);
  }
  return pushTo(sub, payload);
}

/* ---------- lesson reminders ---------- */
const LEAD_OPTIONS = [10, 15, 30];
const DEFAULT_LEAD = 15;
const LESSON_LATE_MAX = 25;   // a reminder more than this late is not worth sending
const SENT_KEEP = 24;

function lessonLead(sub) {
  const n = Number(sub && sub.leadMin);
  return LEAD_OPTIONS.indexOf(n) >= 0 ? n : DEFAULT_LEAD;
}
function mutedList(sub) {
  const m = sub && sub.muted;
  return Array.isArray(m) ? m.map(String).slice(0, 60) : [];
}
function todaysLessons(userDoc, tz) {
  const today = localParts(tz).date;
  const sched = rawStore(userDoc, 'schedule');
  if (!Array.isArray(sched)) return [];
  return sched
    .filter(l => l && l.date === today && /^\d{1,2}:\d{2}$/.test(String(l.start || '')))
    .sort((a, b) => (String(a.start) < String(b.start) ? -1 : 1));
}
function hhmm(v) {
  const p = String(v || '').split(':').map(Number);
  return (p[0] < 10 ? '0' : '') + p[0] + ':' + (p[1] < 10 ? '0' : '') + p[1];
}
function buildLessonMessage(sub, lesson, lead) {
  const ar = sub.lang === 'ar';
  const subject = String(lesson.subject || lesson.title || (ar ? 'حصة' : 'Lesson')).slice(0, 60);
  const time = hhmm(lesson.start);
  const title = ar
    ? 'بعد ' + lead + ' دقيقة · ' + subject
    : 'In ' + lead + ' min · ' + subject;
  const body = ar
    ? time + ' · ' + String(lesson.title || subject).slice(0, 80) + ' — استعد وافتح ستادي ديسك.'
    : time + ' · ' + String(lesson.title || subject).slice(0, 80) + ' — get ready and open StudyDesk.';
  return {
    title: clip(title, 90),
    body: clip(body, 240),
    lang: ar ? 'ar' : 'en',
    dir: ar ? 'rtl' : 'ltr',
    url: './index.html#calendar',
    tag: 'studydesk-lesson'
  };
}
function dueLesson(sub, userDoc, nowLocal) {
  const lead = lessonLead(sub);
  const muted = mutedList(sub);
  const sent = Array.isArray(sub.sentLessons) ? sub.sentLessons.map(String) : [];
  const nowMin = minutesBetween('00:00', nowLocal.time);
  const list = todaysLessons(userDoc, sub.tz);
  for (const l of list) {
    const subject = String(l.subject || l.title || '');
    if (muted.indexOf(subject) >= 0) continue;
    const at = minutesBetween('00:00', hhmm(l.start)) - lead;
    const late = nowMin - at;
    if (late < 0) continue;
    if (late > LESSON_LATE_MAX) continue;
    const key = nowLocal.date + '|' + hhmm(l.start) + '|' + subject;
    if (sent.indexOf(key) >= 0) continue;
    return { lesson: l, lead, key };
  }
  return null;
}

/* ---------- the scheduled pass ---------- */
async function runTick() {
  const subs = await listDocs(COL_SUBS, 200);
  const out = { checked: 0, sent: 0, skipped: 0, failed: 0, removed: 0, details: [] };
  for (const entry of subs) {
    const sub = entry.data;
    out.checked++;
    if (!sub || !sub.endpoint || !sub.p256dh || !sub.auth || sub.enabled === false) { out.skipped++; continue; }
    const nowLocal = localParts(sub.tz);
    if (sub.lastSentDate === nowLocal.date) { out.skipped++; continue; }
    if (!/^\d{2}:\d{2}$/.test(String(sub.time || ''))) { out.skipped++; continue; }
    const late = minutesBetween(sub.time, nowLocal.time);
    if (late < 0) { out.skipped++; continue; }
    if (late > SEND_WINDOW_MIN) {
      // Too late to be useful today: record the day so it cannot fire at night.
      await docTx(entry.name, (cur) => ({ data: Object.assign({}, cur || sub, { lastSentDate: nowLocal.date, lastSkipped: 'late' }) }));
      out.skipped++;
      continue;
    }
    let userDoc = null;
    if (sub.uid) {
      try { userDoc = (await readDoc(docName('studydeskUsers', sub.uid))).data; } catch (e) { userDoc = null; }
    }
    const payload = buildMessage(sub, userDoc);
    const res = await deliver(sub, payload);
    if (res.ok) {
      out.sent++;
      await docTx(entry.name, (cur) => ({
        data: Object.assign({}, cur || sub, { lastSentDate: nowLocal.date, lastSentAt: new Date().toISOString(), lastStatus: res.status })
      }));
    } else if (res.gone) {
      out.removed++;
      await deleteDoc(entry.name);
    } else {
      out.failed++;
      await docTx(entry.name, (cur) => ({ data: Object.assign({}, cur || sub, { lastError: res.error || ('HTTP ' + res.status), lastErrorAt: new Date().toISOString() }) }));
    }
    out.details.push({ status: res.status, ok: !!res.ok, title: payload.title });
  }

  /* Lesson reminders: their own pass, so switching the daily reminder off never
     silences them and vice versa. A lesson that was deleted from the timetable
     simply is not in the list, so it cannot fire. */
  for (const entry of subs) {
    const sub = entry.data;
    if (!sub || !sub.lessonEnabled || sub.enabled === false) continue;
    if (sub.kind === 'fcm' ? !sub.token : (!sub.endpoint || !sub.p256dh || !sub.auth)) continue;
    const nowLocal = localParts(sub.tz);
    let userDoc = null;
    if (sub.uid) {
      try { userDoc = (await readDoc(docName('studydeskUsers', sub.uid))).data; } catch (e) { userDoc = null; }
    }
    if (!userDoc) continue;
    const due = dueLesson(sub, userDoc, nowLocal);
    if (!due) continue;
    const payload = buildLessonMessage(sub, due.lesson, due.lead);
    const res = await deliver(sub, payload);
    const sent = (Array.isArray(sub.sentLessons) ? sub.sentLessons.map(String) : []).concat([due.key]).slice(-SENT_KEEP);
    const patch = { sentLessons: sent, lastLessonKey: due.key, lastLessonAt: new Date().toISOString(), lastLessonStatus: res.status };
    if (res.ok) { out.sent++; out.lessons = (out.lessons || 0) + 1; }
    else if (res.gone && sub.kind === 'fcm') { await deleteDoc(entry.name); out.removed++; continue; }
    else { out.failed++; patch.lastError = res.error || ('HTTP ' + res.status); }
    await docTx(entry.name, (cur) => ({ data: Object.assign({}, cur || sub, patch) }));
    out.details.push({ status: res.status, ok: !!res.ok, title: payload.title, lesson: true });
  }
  return out;
}

/* ---------- handler ---------- */
module.exports = async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (allowedOrigin(origin) && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

  if (req.method === 'GET') {
    let store = false;
    try { await listDocs(COL_SUBS, 1); store = true; } catch (e) { store = false; }
    return send(res, 200, {
      ready: vapidReady() && !!serviceAccount(),
      build: BUILD,
      store: store,
      vapid: VAPID_PUBLIC || null,
      webpush: !!webpush
    });
  }
  if (req.method !== 'POST') return send(res, 405, { code: 'METHOD' });

  let body;
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch (e) { return send(res, 400, { code: 'BODY' }); }

  const action = String(body.action || '');
  const ip = clientIp(req);

  try {
    if (action === 'subscribe') {
      if (!vapidReady()) return send(res, 503, { code: 'SETUP' });
      if (!(await underLimit('push:sub:' + ip, 40, HOUR))) return send(res, 429, { code: 'RATE' });
      const s = body.subscription || {};
      const fcmToken = body.kind === 'fcm' ? String(body.token || '').slice(0, 400) : '';
      const endpoint = fcmToken ? ('fcm:' + sha(fcmToken).slice(0, 32)) : String(s.endpoint || '');
      const keys = s.keys || {};
      if (!fcmToken && (!/^https:\/\//.test(endpoint) || !keys.p256dh || !keys.auth)) return send(res, 400, { code: 'SUB' });
      const uid = body.idToken ? await verifyIdToken(body.idToken) : null;
      if (body.idToken && !uid) return send(res, 401, { code: 'AUTH' });
      const time = /^\d{2}:\d{2}$/.test(String(body.time || '')) ? body.time : '07:00';
      const tz = typeof body.tz === 'string' && body.tz.length < 64 ? body.tz : 'Africa/Cairo';
      const lang = body.lang === 'ar' ? 'ar' : 'en';
      const plan = body.plan && typeof body.plan === 'object' ? JSON.stringify(body.plan).slice(0, 2000) : null;
      const id = sha(endpoint).slice(0, 40);
      const name = docName(COL_SUBS, id);
      const existing = await readDoc(name);
      const base = existing.exists ? existing.data : {};
      const data = {
        uid: uid || base.uid || '',
        endpoint,
        p256dh: String(keys.p256dh),
        auth: String(keys.auth),
        time, tz, lang,
        enabled: true,
        kind: body.kind === 'fcm' ? 'fcm' : (base.kind || 'webpush'),
        token: String(body.token || base.token || '').slice(0, 400),
        lessonEnabled: body.lessonEnabled === undefined ? !!base.lessonEnabled : !!body.lessonEnabled,
        leadMin: lessonLead({ leadMin: body.leadMin !== undefined ? body.leadMin : base.leadMin }),
        muted: Array.isArray(body.muted) ? body.muted.map(String).slice(0, 60) : (base.muted || []),
        sound: String(body.sound || base.sound || 'studydesk_default').slice(0, 60),
        planJson: plan || base.planJson || '',
        createdAt: base.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        purgeAt: { ts: new Date(Date.now() + 400 * 24 * HOUR).toISOString() }
      };
      await docTx(name, () => ({ data }));
      return send(res, 200, { ok: true, subscribed: true, time, tz });
    }

    if (action === 'unsubscribe') {
      const endpoint = String(body.endpoint || '');
      if (!endpoint) return send(res, 400, { code: 'SUB' });
      const id = sha(endpoint).slice(0, 40);
      await deleteDoc(docName(COL_SUBS, id));
      return send(res, 200, { ok: true, subscribed: false });
    }

    if (action === 'plan') {
      const uid = body.idToken ? await verifyIdToken(body.idToken) : null;
      if (body.idToken && !uid) return send(res, 401, { code: 'AUTH' });
      const plan = body.plan && typeof body.plan === 'object' ? JSON.stringify(body.plan).slice(0, 2000) : '';
      if (!plan) return send(res, 400, { code: 'PLAN' });
      const lang = body.lang === 'ar' ? 'ar' : 'en';
      const endpoint = String(body.endpoint || '');
      const subs = await listDocs(COL_SUBS, 200);
      let touched = 0;
      for (const entry of subs) {
        const sub = entry.data || {};
        if (!sub.endpoint) continue;
        if (uid) { if (sub.uid !== uid) continue; }
        else if (!endpoint || sub.endpoint !== endpoint) continue;
        await docTx(entry.name, (cur) => ({ data: Object.assign({}, cur || sub, { planJson: plan, lang, updatedAt: new Date().toISOString() }) }));
        touched++;
      }
      return send(res, 200, { ok: true, updated: touched });
    }

    if (action === 'prefs') {
      const uid = body.idToken ? await verifyIdToken(body.idToken) : null;
      if (body.idToken && !uid) return send(res, 401, { code: 'AUTH' });
      const endpoint = String(body.endpoint || '');
      const token = String(body.token || '');
      const subs = await listDocs(COL_SUBS, 200);
      const mine = subs.filter(e => {
        const s = e.data || {};
        if (endpoint) return s.endpoint === endpoint;
        if (token) return s.token === token;
        if (uid) return s.uid === uid;
        return false;
      });
      if (!mine.length) return send(res, 404, { code: 'NOSUB' });
      const patch = {};
      if (body.lessonEnabled !== undefined) patch.lessonEnabled = !!body.lessonEnabled;
      if (body.leadMin !== undefined) patch.leadMin = lessonLead({ leadMin: body.leadMin });
      if (Array.isArray(body.muted)) patch.muted = body.muted.map(String).slice(0, 60);
      if (body.sound !== undefined) patch.sound = String(body.sound || 'studydesk_default').slice(0, 60);
      if (body.enabled !== undefined) patch.enabled = !!body.enabled;
      if (/^\d{2}:\d{2}$/.test(String(body.time || ''))) patch.time = body.time;
      patch.updatedAt = new Date().toISOString();
      for (const entry of mine) {
        await docTx(entry.name, (cur) => ({ data: Object.assign({}, cur || entry.data, patch) }));
      }
      return send(res, 200, Object.assign({ ok: true, updated: mine.length }, patch));
    }

    if (action === 'test') {
      if (!vapidReady()) return send(res, 503, { code: 'SETUP' });
      if (!(await underLimit('push:test:' + ip, 20, HOUR))) return send(res, 429, { code: 'RATE' });
      const uid = body.idToken ? await verifyIdToken(body.idToken) : null;
      if (body.idToken && !uid) return send(res, 401, { code: 'AUTH' });
      const endpoint = String(body.endpoint || '');
      const token = String(body.token || '');
      const subs = await listDocs(COL_SUBS, 200);
      const targets = subs.filter(e => {
        const s = e.data || {};
        if (s.enabled === false) return false;
        if (token) return s.token === token;
        if (!s.endpoint) return false;
        if (endpoint) return s.endpoint === endpoint;
        return uid ? s.uid === uid : false;
      });
      if (!targets.length) return send(res, 404, { code: 'NOSUB' });
      let userDoc = null;
      if (uid) { try { userDoc = (await readDoc(docName('studydeskUsers', uid))).data; } catch (e) { userDoc = null; } }
      let sent = 0;
      for (const entry of targets) {
        const sub = entry.data;
        const payload = buildMessage(sub, userDoc);
        payload.title = (payload.lang === 'ar' ? 'تجربة · ' : 'Test · ') + payload.title;
        const r = await deliver(sub, payload);
        if (r.ok) sent++;
        else if (r.gone) await deleteDoc(entry.name);
      }
      return send(res, 200, { ok: true, sent: sent, title: buildMessage(targets[0].data, userDoc).title });
    }

    if (action === 'status') {
      const uid = body.idToken ? await verifyIdToken(body.idToken) : null;
      if (body.idToken && !uid) return send(res, 401, { code: 'AUTH' });
      const endpoint = String(body.endpoint || '');
      const subs = await listDocs(COL_SUBS, 200);
      const mine = subs.filter(e => {
        const s = e.data || {};
        if (uid) return s.uid === uid;
        return endpoint ? s.endpoint === endpoint : false;
      });
      const first = mine[0] ? mine[0].data : null;
      return send(res, 200, {
        ok: true,
        subscriptions: mine.length,
        enabled: first ? first.enabled !== false : false,
        time: first ? first.time : null,
        tz: first ? first.tz : null,
        lastSentDate: first ? first.lastSentDate || null : null,
        lessonEnabled: first ? !!first.lessonEnabled : false,
        leadMin: first ? lessonLead(first) : DEFAULT_LEAD,
        muted: first ? mutedList(first) : [],
        sound: first && first.sound ? first.sound : 'studydesk_default',
        kind: first && first.kind ? first.kind : 'webpush',
        lastSentTime: first && first.lastSentAt ? new Date(first.lastSentAt).toISOString().slice(11, 16) : null,
        error: first && first.lastError ? first.lastError : null
      });
    }

    if (action === 'tick') {
      if (!(await underLimit('push:tick:' + ip, 120, HOUR))) return send(res, 429, { code: 'RATE' });
      if (!vapidReady() || !serviceAccount()) return send(res, 503, { code: 'SETUP' });
      const out = await runTick();
      return send(res, 200, Object.assign({ ok: true, build: BUILD, at: new Date().toISOString() }, out));
    }

    return send(res, 400, { code: 'ACTION' });
  } catch (err) {
    return send(res, 500, { code: 'FAIL', error: String((err && err.message) || err).slice(0, 200) });
  }
};
