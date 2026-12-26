#!/usr/bin/env node
/* Fails the build if a secret is committed.
 *
 * The repo is public and every commit is permanent, so a key that lands here is
 * a key that has to be rotated, not just deleted. This runs on every push (see
 * .github/workflows/security-checks.yml) and locally with:
 *
 *   node scripts/secret-scan.js
 *
 * The one allowed match is the Firebase web config in assets/firebase.js: that
 * key is public by design (it identifies the project; the database rules and the
 * key restrictions are what protect it). It is pinned by exact value below.
 *
 * data/ is skipped: it holds the curriculum corpus, tens of megabytes of book
 * text, and nothing there is a credential.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PUBLIC_FIREBASE_KEY = 'AIzaSyDwgFd9q0Z0JN_ZgD2Bs1j18X3_I1pK6hI';
const SKIP_DIRS = ['node_modules', '.git', 'data', 'android/app/build', 'android/build', 'www'];
const SKIP_FILES = ['package-lock.json', 'scripts/secret-scan.js'];
const MAX_BYTES = 2 * 1024 * 1024;

const RULES = [
  { name: 'Google API key', re: /AIza[0-9A-Za-z_-]{30,}/g, allow: v => v === PUBLIC_FIREBASE_KEY },
  { name: 'private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'Stripe/OpenAI style key', re: /\bsk-[A-Za-z0-9]{20,}/g },
  { name: 'Brevo API key', re: /\bxkeysib-[A-Za-z0-9-]{20,}/g },
  { name: 'Resend API key', re: /\bre_[A-Za-z0-9_]{20,}/g },
  { name: 'service-account JSON field', re: /"private_key"\s*:\s*"-----/g },
  { name: 'assigned secret', re: /\b(GEMINI_API_KEY|BREVO_API_KEY|VAPID_PRIVATE_KEY|RESET_SECRET|FIREBASE_SERVICE_ACCOUNT)\s*[=:]\s*['"]?[A-Za-z0-9_\-+/=.]{16,}/g }
];

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (SKIP_DIRS.some(d => rel === d || rel.startsWith(d + '/'))) continue;
    if (entry.isDirectory()) { walk(full, out); continue; }
    if (SKIP_FILES.includes(rel)) continue;
    if (!entry.isFile()) continue;
    let size = 0;
    try { size = fs.statSync(full).size; } catch (e) { continue; }
    if (size > MAX_BYTES) continue;
    out.push(rel);
  }
  return out;
}

const files = walk(ROOT, []);
const hits = [];
for (const rel of files) {
  let text;
  try { text = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { continue; }
  if (text.indexOf('\u0000') !== -1) continue;            // binary
  const lines = text.split('\n');
  for (const rule of RULES) {
    for (let i = 0; i < lines.length; i++) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(lines[i]))) {
        const value = m[0];
        if (rule.allow && rule.allow(value)) continue;
        hits.push({ file: rel, line: i + 1, rule: rule.name, sample: value.slice(0, 12) + '…' });
      }
    }
  }
}

if (hits.length) {
  console.error('secret-scan: possible secrets in ' + hits.length + ' place(s):');
  for (const h of hits) console.error('  ' + h.file + ':' + h.line + '  ' + h.rule + '  (' + h.sample + ')');
  console.error('Remove the value, rotate it, and keep it in the Vercel environment instead.');
  process.exit(1);
}
console.log('secret-scan: clean (' + files.length + ' files checked)');
