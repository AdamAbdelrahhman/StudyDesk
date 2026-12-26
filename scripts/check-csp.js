#!/usr/bin/env node
/* Keeps the Content-Security-Policy in index.html honest.
 *
 * index.html has three inline <script> blocks that must run before first paint
 * (theme, language, font size). A strict policy without 'unsafe-inline' can only
 * allow them by hash, and a hash breaks the page the moment someone edits one of
 * those blocks and forgets to update the meta tag. So this script recomputes the
 * hashes and compares them with what the page actually declares.
 *
 *   node scripts/check-csp.js           exit 1 if the page's hashes are stale
 *   node scripts/check-csp.js --print   print the exact meta tag to paste back
 *
 * Runs in CI on every push (see .github/workflows/secret-scan.yml).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HTML = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(HTML, 'utf8');

const inline = [];
const re = /<script>([\s\S]*?)<\/script>/g;
let m;
while ((m = re.exec(html))) inline.push(m[1]);
if (!inline.length) {
  console.error('check-csp: no inline scripts found in index.html - did the boot scripts move?');
  process.exit(1);
}
const hashes = inline.map(src => "'sha256-" + crypto.createHash('sha256').update(src, 'utf8').digest('base64') + "'");

const policy = [
  "default-src 'self'",
  // The Firebase SDK is imported from gstatic at runtime; pdf.js from a CDN.
  "script-src 'self' https://www.gstatic.com https://cdn.jsdelivr.net https://unpkg.com " + hashes.join(' '),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self' https://studydesk-ai-zeta.vercel.app https://*.googleapis.com https://*.firebaseio.com https://firebaseinstallations.googleapis.com https://securetoken.googleapis.com https://elearnningcontent.blob.core.windows.net https://cdn.jsdelivr.net https://unpkg.com",
  "worker-src 'self' blob: https://cdn.jsdelivr.net https://unpkg.com",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "manifest-src 'self'"
].join('; ');

const tag = '<meta http-equiv="Content-Security-Policy" content="' + policy + '">';

if (process.argv.includes('--print')) {
  console.log(tag);
  process.exit(0);
}

const declared = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1];
if (!declared) {
  console.error('check-csp: index.html has no Content-Security-Policy meta tag.');
  process.exit(1);
}
const missing = hashes.filter(h => declared.indexOf(h) === -1);
const stale = (declared.match(/'sha256-[^']+'/g) || []).filter(h => hashes.indexOf(h) === -1);
if (missing.length || stale.length) {
  console.error('check-csp: the inline script hashes no longer match index.html.');
  if (missing.length) console.error('  missing: ' + missing.join(' '));
  if (stale.length) console.error('  stale:   ' + stale.join(' '));
  console.error('  fix: node scripts/check-csp.js --print  then paste the tag back into <head>');
  process.exit(1);
}
if (declared !== policy) {
  console.error('check-csp: the policy text differs from scripts/check-csp.js.');
  console.error('  fix: node scripts/check-csp.js --print  then paste the tag back into <head>');
  process.exit(1);
}
console.log('check-csp: ok (' + hashes.length + ' inline scripts hashed)');
