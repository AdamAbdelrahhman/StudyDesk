#!/usr/bin/env node
/* Writes (or checks) manifest.json: the sha256 of every file the build ships.

   Why: deploys to this repo go through the GitHub web upload page, which
   sometimes commits the tree as it was a moment earlier. That produced commits
   that changed nothing and files that silently kept their old content, so the
   live site and the repo disagreed and nobody could tell which build was up.

   Run `node scripts/build-manifest.js` after an intentional rebuild.
   `node scripts/build-manifest.js --check` fails when main and the manifest
   disagree, and names the file. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const FILES = [
  'index.html',
  'sw.js',
  'build.json',
  'assets/core.js',
  'assets/app.js',
  'assets/data.js',
  'assets/firebase.js',
  'assets/security.js',
  'assets/app.css',
  'assets/themes.css',
  'assets/ui.css',
  'assets/ui.js',
  'assets/motion.css',
  'assets/polish.css',
  'assets/polish.js',
  'assets/custom-theme.css',
  'assets/custom-theme.js'
];

function hash(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

const check = process.argv.includes('--check');
const buildPath = path.join(ROOT, 'build.json');
const build = fs.existsSync(buildPath) ? (JSON.parse(fs.readFileSync(buildPath, 'utf8')).build || '') : '';

const now = {};
for (const rel of FILES) {
  const h = hash(rel);
  if (h) now[rel] = h;
}

const manifestPath = path.join(ROOT, 'manifest.json');

if (!check) {
  fs.writeFileSync(manifestPath, JSON.stringify({ build, files: now }, null, 2) + '\n');
  console.log('manifest.json written for build ' + build + ' (' + Object.keys(now).length + ' files)');
  process.exit(0);
}

if (!fs.existsSync(manifestPath)) {
  console.error('manifest.json is missing. Run: node scripts/build-manifest.js');
  process.exit(1);
}

const expected = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const want = expected.files || {};
const drift = [];
/* Everything the manifest claims must be on disk and unchanged. */
for (const rel of Object.keys(want)) {
  if (now[rel] === undefined) {
    drift.push(rel + ': in manifest but missing on disk');
  } else if (want[rel] !== now[rel]) {
    drift.push(rel + ': manifest ' + want[rel].slice(0, 12) + ', on disk ' + now[rel].slice(0, 12));
  }
}
/* A file that ships but is not in the manifest yet cannot be verified either way.
   That happens when the web upload page commits a directory before the manifest
   commit lands; warn loudly, do not fail the build for it. */
for (const rel of FILES) {
  if (want[rel] === undefined) {
    console.log('::warning file=' + rel + '::ships but is not in manifest.json yet; commit the regenerated manifest to cover it');
  }
}
if (build && expected.build && build !== expected.build) {
  drift.push('build.json: manifest says ' + expected.build + ', on disk says ' + build);
}

if (drift.length) {
  console.error('The build does not match manifest.json:');
  for (const line of drift) console.error('  - ' + line);
  console.error('');
  console.error('If the change was intentional, run `node scripts/build-manifest.js` and commit manifest.json');
  console.error('with the rebuilt files. If it was not, a deploy did not land: re-upload the file above');
  console.error('and check it landed with `git show HEAD:<file> | sha256sum`.');
  process.exit(1);
}
console.log('Build ' + build + ' matches manifest.json (' + Object.keys(want).length + ' files).');
