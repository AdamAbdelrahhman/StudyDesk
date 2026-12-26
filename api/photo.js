// Vercel serverless endpoint for StudyDesk: read a timetable from a photo.
// Same conventions as api/chat.js: ALLOWED_ORIGIN, GEMINI_API_KEY from the environment,
// strict CORS preflight, and a JSON-only answer the app can trust.
//
// POST { image: "<base64, no data: prefix>", mimeType: "image/jpeg",
//        month: "2026-12", hint: "..." }
// -> { lessons: [ { date, start, end, subject, lesson, weight } ], model, ms }

const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://adamabdelrahhman.github.io';
const gate = require('../lib/security');

const MAX_BYTES = 6 * 1024 * 1024;
// Only one model actually answers for this project: the others 404 as unavailable to new users.
const MODEL = 'gemini-3.5-flash-lite';
const ATTEMPTS = 3;
const PER_ATTEMPT_MS = 16000;

const buckets = new Map();
function send(res, status, payload) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8').end(JSON.stringify(payload));
}
// Exact origin only (lib/security.js).
function allowedOrigin(origin) { return gate.allowedOrigin(origin); }
function rateLimited(key) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now - bucket.start > 60000) { bucket = { start: now, count: 0 }; buckets.set(key, bucket); }
  bucket.count++;
  return bucket.count > 12;
}

const INSTRUCTIONS = [
  'You read a photograph of a school timetable and turn it into machine-readable lessons.',
  'Return ONLY one valid JSON object, no Markdown fences and no prose, in exactly this shape:',
  '{"lessons":[{"date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM","subject":"...","lesson":"...","weight":"heavy|medium|light"}]}',
  'How to read the page:',
  '- The photo may be rotated by any quarter turn. Read it the right way up.',
  '- The plan is usually a grid. Days may run down the page or across it, and session columns or rows carry their times in a header such as 4:00-4:40.',
  '- For every filled cell, emit one lesson: the day gives the date, the column gives start and end, the cell gives the subject and the lesson line.',
  '- Arabic-Indic digits (٤:٠٠) are times too: convert them to 24-hour HH:MM.',
  '- Times printed as a range are start and end. A single printed start means 40 minutes unless the page says otherwise.',
  '- If a day shows a weekday name and no date, use the matching date of the month given below.',
  '- Keep Arabic exactly as printed, including the lesson line. Do not translate.',
  '- weight: heavy for the main subjects, light for short review or reserve sessions, otherwise medium.',
  '- Never invent a subject, a lesson or a time that is not on the page. If a cell is empty, emit nothing for it.',
  '- A subject is a school subject (عربي، رياضيات، Science، تاريخ، فلسفة، منطق، English...). Never use table labels such as جلسة، جلسات، احتياطي، ملاحظات، اليوم، الحصة as a subject.',
  '- The subject field holds a school subject name and nothing else: never a page reference such as "ص 101-105", never a table label such as جلسة، جلسات، احتياطي، ملاحظات، الحصة، اليوم, and never a fragment of the lesson line.',
  '- These are school sessions in the afternoon and evening. A slot printed in the evening must never become a morning time: 8:00 in an evening column is 20:00, and any 24-hour time from 12:00 to 23:59 stays as printed.',
  '- If the photo is too blurry or is not a timetable, return {"lessons":[]}.'
].join('\n');

function pickJson(text) {
  let body = String(text || '').trim();
  body = body.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const first = body.indexOf('{');
  const last = body.lastIndexOf('}');
  if (first >= 0 && last > first) body = body.slice(first, last + 1);
  return JSON.parse(body);
}

function cleanLessons(raw) {
  const out = [];
  const pad = n => (n < 10 ? '0' : '') + n;
  const iso = v => {
    const s = String(v || '').trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/.exec(s);
    if (m) { let y = +m[3]; if (y < 100) y += 2000; return y + '-' + pad(+m[2]) + '-' + pad(+m[1]); }
    return '';
  };
  const hhmm = v => {
    const m = /(\d{1,2})\s*[:.]\s*(\d{2})/.exec(String(v || ''));
    if (!m) return '';
    const h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return '';
    return pad(h) + ':' + pad(mi);
  };
  const weight = v => {
    const s = String(v || '').toLowerCase();
    if (/heavy|تقيل|ثقيل/.test(s)) return 'heavy';
    if (/light|خفيف/.test(s)) return 'light';
    return 'medium';
  };
  (Array.isArray(raw) ? raw : []).forEach(item => {
    if (!item || typeof item !== 'object') return;
    const date = iso(item.date);
    const subject = String(item.subject || '').trim().slice(0, 80);
    const start = hhmm(item.start || item.time);
    const end = hhmm(item.end || item.to);
    if (!date || !subject || !start) return;
    let mins = 40;
    if (end) {
      const a = (+start.slice(0, 2)) * 60 + (+start.slice(3));
      const b = (+end.slice(0, 2)) * 60 + (+end.slice(3));
      if (b > a && b - a <= 600) mins = b - a;
    }
    out.push({
      date,
      start,
      end: end || '',
      minutes: mins,
      subject,
      lesson: String(item.lesson || item.title || '').trim().slice(0, 160),
      weight: weight(item.weight)
    });
  });
  const seen = new Set();
  return out.filter(l => {
    const k = l.date + '|' + l.start + '|' + l.subject;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function withTimeout(promise, ms, tag) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(tag)), ms);
    promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
  });
}

async function askModel(apiKey, model, prompt, mimeType, data) {
  const body = {
    contents: [{
      role: 'user',
      parts: [
        { text: prompt },
        { inline_data: { mime_type: mimeType, data } }
      ]
    }],
    generation_config: { temperature: 0.15, maxOutputTokens: 4096, responseMimeType: 'application/json' }
  };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body)
  });
  const json = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, json };
}

function interactionText(json) {
  const steps = Array.isArray(json && json.steps) ? json.steps
    : (Array.isArray(json && json.outputs) ? json.outputs : []);
  const parts = [];
  steps.forEach(step => {
    if (!step || !['model_output', 'text'].includes(step.type)) return;
    (Array.isArray(step.content) ? step.content : []).forEach(part => {
      if (part && part.type === 'text' && part.text) parts.push(part.text);
    });
  });
  if (parts.length) return parts.join('');
  return typeof (json && json.output_text) === 'string' ? json.output_text : '';
}

async function askInteractions(apiKey, model, prompt, mimeType, data) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      model,
      store: false,
      system_instruction: 'You read photographs of school timetables and answer with one JSON object only. Never refuse, never advise, never ask questions.',
      input: [{
        type: 'user_input',
        content: [
          { type: 'text', text: prompt },
          { type: 'image', mime_type: mimeType, data }
        ]
      }],
      generation_config: { temperature: 0.15, max_output_tokens: 4096 }
    })
  });
  const json = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, json };
}

function textOf(json) {
  const cands = (json && json.candidates) || [];
  for (const c of cands) {
    const parts = (c && c.content && c.content.parts) || [];
    const text = parts.map(p => p && p.text ? p.text : '').join('');
    if (text) return text;
  }
  return '';
}

module.exports = async function handler(req, res) {
  gate.securityHeaders(res);
  const origin = req.headers.origin || '';
  if (!allowedOrigin(origin)) return send(res, 403, { error: 'Origin not allowed.' });
  res.setHeader('Access-Control-Allow-Origin', origin || ALLOWED_ORIGIN);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });

  const ip = (req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  if (rateLimited(ip)) return send(res, 429, { error: 'استنى شوية وجرب تاني بعد دقيقة.' });

  /* Identity and quota before the model is touched. */
  let early;
  try {
    early = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  } catch (e) {
    return send(res, 400, { error: 'BADBODY' });
  }
  const admission = await gate.aiGate(req, early, 'photo');
  if (!admission.ok) return send(res, admission.status, admission.body);

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return send(res, 503, { error: 'قارئ الصور لسه مش متظبط. جرب تاني بعد شوية.' });

  try {
    const t0 = Date.now();
    const body = early;
    let image = String(body.image || '').replace(/^data:[^,]*,/, '');
    const mimeType = String(body.mimeType || 'image/jpeg').toLowerCase();
    if (!image) return send(res, 400, { error: 'مفيش صورة في الطلب.' });
    if (!/^image\/(jpeg|jpg|png|webp|heic|heif)$/.test(mimeType)) return send(res, 400, { error: 'نوع الصورة مش مدعوم.' });
    if (image.length * 0.75 > MAX_BYTES) return send(res, 413, { error: 'الصورة كبيرة أوي. جرب صورة أصغر.' });

    const month = String(body.month || '').slice(0, 7);
    const hint = String(body.hint || '').slice(0, 300);
    const prompt = INSTRUCTIONS +
      '\nThe month this timetable covers: ' + (month || 'the month printed on the page') + '.' +
      (hint ? '\nExtra context from the student: ' + hint : '');

    let lastStatus = 0;
    let lastText = '';
    let lastModel = '';
    let sawEmptyTimetable = false;
    const trail = [];
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      for (const api of ['generateContent', 'interactions']) {
        let r;
        try {
          r = await withTimeout(
            api === 'generateContent'
              ? askModel(apiKey, MODEL, prompt, mimeType, image)
              : askInteractions(apiKey, MODEL, prompt, mimeType, image),
            PER_ATTEMPT_MS, 'timeout'
          );
        } catch (e) {
          trail.push({ attempt, api, status: 0, text: false, sample: String(e && e.message || e).slice(0, 60) });
          continue;
        }
        lastStatus = r.status;
        const text = api === 'generateContent' ? textOf(r.json) : interactionText(r.json);
        trail.push({
          attempt, api, status: r.status, text: !!text,
          sample: text ? String(text).slice(0, 100) : JSON.stringify(r.json).slice(0, 100)
        });
        if (!r.ok || !text) continue;
        let parsed;
        try { parsed = pickJson(text); } catch (e) {
          lastText = text; lastModel = MODEL;
          continue;
        }
        const raw = parsed && Array.isArray(parsed.lessons) ? parsed.lessons : null;
        const lessons = cleanLessons(raw);
        if (lessons.length) {
          return send(res, 200, { lessons, model: MODEL, api, attempt, count: lessons.length, ms: Date.now() - t0 });
        }
        /* a valid answer that says there are no lessons is different from a failed read */
        if (raw && raw.length === 0) sawEmptyTimetable = true;
        lastText = text; lastModel = MODEL;
      }
    }
    /* The old answer carried the model's raw output and the attempt trail to
       the browser. That is server detail, so it is logged here instead: statuses
       and model names only, never the student's page. */
    console.warn('[photo] no lessons', JSON.stringify({
      notice: sawEmptyTimetable ? 'no_lessons' : 'provider_busy',
      status: lastStatus,
      attempts: trail.map(t => ({ attempt: t.attempt, api: t.api, status: t.status, text: !!t.text }))
    }));
    return send(res, 200, {
      lessons: [],
      notice: sawEmptyTimetable ? 'no_lessons' : 'provider_busy',
      retryable: true,
      status: lastStatus,
      model: lastModel || null,
      ms: Date.now() - t0
    });
  } catch (err) {
    return send(res, 200, { lessons: [], notice: 'internal_error', retryable: true });
  }
};
