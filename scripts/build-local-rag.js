// Build a local, page-aware curriculum index from the official PDF list.
//
// Output: one shard per grade and term, data/rag/<gradeId>-t<term>.json, so the API can load
// only the grade a student is asking about and can never mix grades together.
//
// Usage:
//   node scripts/build-local-rag.js --grade sec1 --term 1
//   node scripts/build-local-rag.js --grade all --time-budget-minutes 330 --commit
//
// With no arguments in GitHub Actions, publish each finished book and stop within ~160 minutes.
// The next run picks up the latest shard on the branch, including any saved OCR pages.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { performance } = require('perf_hooks');

const PARSER_VERSION = 4;
const SHARD_VERSION = 2;
const MAX_CHARS = 1400;
const OVERLAP = 180;
const OCR_DPI = process.env.OCR_DPI || '200';
const OCR_PSM = process.env.OCR_PSM || '6';
const OCR_CONCURRENCY = Math.max(1, Math.trunc(Number(process.env.OCR_CONCURRENCY) || 4));
const SAVE_RESERVE_MS = 3 * 60000;
const OCR_LANG = { Arabic: 'ara+eng', English: 'eng', French: 'fra+eng', Spanish: 'spa+eng', German: 'deu+eng', Italian: 'ita+eng' };

const GRADES = [
  { id: 'sec1', name: 'Secondary 1' },
  { id: 'prep1', name: 'Preparatory 1' },
  { id: 'prep2', name: 'Preparatory 2' },
  { id: 'prep3', name: 'Preparatory 3' },
  { id: 'p4', name: 'Primary 4' },
  { id: 'p5', name: 'Primary 5' },
  { id: 'p6', name: 'Primary 6' },
  { id: 'sec2', name: 'Secondary 2' }
];

function parseArgs(argv) {
  const actionsDefault = process.env.GITHUB_ACTIONS === 'true' && argv.length === 0;
  const args = { actionsDefault, grade: 'all', term: 'all', commit: actionsDefault, timeBudgetMinutes: actionsDefault ? 160 : 0, bookLimit: 0, maxPages: 0, force: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const next = () => argv[++i];
    if (flag === '--grade') args.grade = String(next() || 'all');
    else if (flag === '--term') args.term = String(next() || 'all');
    else if (flag === '--commit') args.commit = true;
    else if (flag === '--no-commit') args.commit = false;
    else if (flag === '--force') args.force = true;
    else if (flag === '--time-budget-minutes') args.timeBudgetMinutes = Number(next() || 0);
    else if (flag === '--book-limit') args.bookLimit = Number(next() || 0);
    else if (flag === '--max-pages') args.maxPages = Number(next() || 0);
  }
  return args;
}

const ARGS = parseArgs(process.argv.slice(2));
const startedAt = performance.now();
const budgetMs = ARGS.timeBudgetMinutes > 0 ? ARGS.timeBudgetMinutes * 60000 : Infinity;
const deadline = startedAt + budgetMs;
const workDeadline = deadline - Math.min(SAVE_RESERVE_MS, budgetMs / 5);
const root = path.join(__dirname, '..');
const ragDir = path.join(root, 'data', 'rag');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studydesk-rag-'));
let books;

class WorkPaused extends Error {}

function remaining(until) {
  return Math.floor(until - performance.now());
}

async function run(command, args, { maxMs = 60000, until = workDeadline, env } = {}) {
  const left = remaining(until);
  if (left <= 0) throw new WorkPaused('Time budget reached');
  const timeout = Math.min(left, maxMs);
  // Kill the process group on Linux, so a Git transport/helper or OCR child cannot outlive the deadline.
  const group = process.platform !== 'win32';
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, detached: group, stdio: ['ignore', 'pipe', 'pipe'] });
    const buffers = { stdout: [], stderr: [] };
    let bytes = 0;
    let failure;
    const kill = error => {
      if (failure) return;
      failure = error;
      try {
        if (group && child.pid) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch (killError) {
        if (killError.code !== 'ESRCH') reject(killError);
      }
    };
    const timer = setTimeout(() => kill(timeout === left ? new WorkPaused('Time budget reached') : new Error(command + ' exceeded its timeout')), timeout);
    for (const name of ['stdout', 'stderr']) {
      child[name].on('data', data => {
        if (failure) return;
        bytes += data.length;
        if (bytes > 40 * 1024 * 1024) kill(new Error(command + ' output exceeded 40 MiB'));
        else buffers[name].push(data);
      });
    }
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else if (code === 0) resolve(Buffer.concat(buffers.stdout).toString('utf8'));
      else {
        const detail = Buffer.concat(buffers.stderr).toString('utf8').trim().split('\n')[0];
        reject(new Error(command + ' exited with ' + (signal || code) + (detail ? ': ' + detail : '')));
      }
    });
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function slug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function normalizeText(value) {
  return String(value || '')
    .replace(/\u0000/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function makeChunks(pageText) {
  const text = normalizeText(pageText);
  if (!text) return [];
  const paragraphs = text.split(/\n{2,}/).map(part => part.trim()).filter(Boolean);
  const chunks = [];
  let current = '';
  for (const paragraph of paragraphs) {
    if (paragraph.length > MAX_CHARS) {
      if (current) { chunks.push(current); current = ''; }
      let start = 0;
      while (start < paragraph.length) {
        const end = Math.min(start + MAX_CHARS, paragraph.length);
        chunks.push(paragraph.slice(start, end));
        if (end === paragraph.length) break;
        start = end - OVERLAP;
      }
      continue;
    }
    if (current && current.length + paragraph.length + 2 > MAX_CHARS) {
      chunks.push(current);
      current = paragraph;
    } else {
      current += (current ? '\n\n' : '') + paragraph;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function pageNeedsOcr(pageText, language) {
  const normalized = normalizeText(pageText);
  if (normalized.length < 40) return true;
  const suspicious = (pageText.match(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g) || []).length;
  if (suspicious >= 2) return true;
  if (suspicious / Math.max(1, pageText.length) > 0.002) return true;
  if (language === 'Arabic') {
    // Arabic books with broken embedded fonts come back as long Latin glyph runs.
    const arabic = (pageText.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || []).length;
    if (normalized.length >= 80 && arabic < 8) return true;
  }
  return false;
}

async function ocrPage(pdfPath, pageNumber, language) {
  const prefix = path.join(temp, 'ocr-' + pageNumber);
  const imagePath = prefix + '.png';
  try {
    await run('pdftoppm', ['-f', String(pageNumber), '-l', String(pageNumber), '-r', OCR_DPI, '-singlefile', '-png', pdfPath, prefix]);
    return await run('tesseract', [imagePath, 'stdout', '-l', language, '--psm', OCR_PSM], {
      maxMs: 120000,
      env: { ...process.env, OMP_THREAD_LIMIT: process.env.OMP_THREAD_LIMIT || '1' }
    });
  } finally {
    fs.rmSync(imagePath, { force: true });
  }
}

let installedLangs;
async function ocrLanguageFor(language) {
  if (!installedLangs) {
    const listing = await run('tesseract', ['--list-langs']);
    installedLangs = new Set(listing.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('List of')));
  }
  const wanted = (OCR_LANG[language] || 'eng').split('+');
  const available = wanted.filter(code => installedLangs.has(code));
  if (!installedLangs.has(wanted[0])) {
    throw new Error('OCR data for ' + wanted[0] + ' is not installed (have: ' + [...installedLangs].join(',') + ')');
  }
  if (available.length !== wanted.length) console.warn('OCR data missing for ' + wanted.filter(code => !available.includes(code)).join(',') + '; using ' + available.join('+'));
  return available.join('+');
}

function shardFile(gradeId, term) {
  return path.join(ragDir, gradeId + '-t' + term + '.json');
}

function readShard(gradeId, term) {
  try {
    const payload = JSON.parse(fs.readFileSync(shardFile(gradeId, term), 'utf8'));
    if (payload && payload.parserVersion === PARSER_VERSION && Array.isArray(payload.chunks) && Array.isArray(payload.books)) return payload;
    throw new Error('Unexpected schema or parser version in ' + path.basename(shardFile(gradeId, term)) + ' (use --force to rebuild)');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function writeShard(payload) {
  fs.mkdirSync(ragDir, { recursive: true });
  const file = shardFile(payload.gradeId, payload.term);
  const tempFile = file + '.tmp';
  fs.writeFileSync(tempFile, JSON.stringify(payload));
  fs.renameSync(tempFile, file);
  return file;
}

let branchRef;
let gitDir;
let unpushed = false;
let uncommitted;
const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
function git(args, until = deadline, maxMs = 25000) {
  return run('git', args, { until, maxMs, env: gitEnv });
}

function errorLine(error) {
  return String(error.message || error).split('\n')[0].slice(0, 200);
}

async function initGit() {
  if (!ARGS.commit) return;
  if (ARGS.actionsDefault) {
    branchRef = process.env.GITHUB_REF;
    if (!branchRef || !branchRef.startsWith('refs/heads/')) throw new Error('Run this workflow on a branch to publish shards');
    // GitHub re-runs check out the original event SHA, not the latest shard commits.
    // Refuse to index from an older checkout if we cannot fetch the current branch.
    await git(['fetch', 'origin', branchRef], workDeadline, 60000);
    await git(['merge', '--ff-only', 'FETCH_HEAD'], workDeadline);
  }
  gitDir = (await git(['rev-parse', '--absolute-git-dir'], workDeadline)).trim();
  await git(['config', 'user.name', 'github-actions[bot]'], workDeadline);
  await git(['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com'], workDeadline);
}

async function commitShard(file, message) {
  await git(['add', '--', file]);
  if (!(await git(['diff', '--cached', '--name-only', '--', file])).trim()) return;
  await git(['commit', '--only', '-m', message, '--', file]);
  unpushed = true;
}

async function pushPending(attempts) {
  if (!unpushed) return;
  for (let attempt = 1; attempt <= attempts && remaining(deadline) > 100; attempt++) {
    try {
      await git(branchRef ? ['push', 'origin', 'HEAD:' + branchRef] : ['push']);
      unpushed = false;
      return;
    } catch (error) {
      console.warn('Push attempt ' + attempt + '/' + attempts + ' failed: ' + errorLine(error));
    }
    if (attempt < attempts && remaining(deadline) > 10000) {
      try {
        // Keep a little time to abort an unsuccessful rebase and restore the local commits.
        await git(['pull', '--rebase', '--autostash', ...(branchRef ? ['origin', branchRef] : [])], deadline - 5000);
      } catch (error) {
        console.warn('Pull/rebase did not complete: ' + errorLine(error));
        if (['rebase-merge', 'rebase-apply'].some(dir => fs.existsSync(path.join(gitDir, dir)))) {
          await git(['rebase', '--abort']);
        }
      }
      await sleep(Math.max(0, Math.min(attempt * 3000, remaining(deadline) - 100)));
    }
  }
  if (unpushed) console.warn('Shard commits are still local; a later checkpoint will retry publishing them.');
}

async function persist(payload, message) {
  const file = writeShard(payload);
  if (!ARGS.commit) return;
  // A push failure leaves a local commit; keep building and retry on the next checkpoint.
  // A commit failure is different: stop before changing shards again, and retry at shutdown.
  uncommitted = { file, message };
  await commitShard(file, message);
  uncommitted = null;
  await pushPending(5);
}

function bookKey(grade, term, book) {
  return [grade.id, term, slug(book.subjectId || book.subject), slug(book.language)].join('-');
}

function chunkBookKey(chunkId) {
  return String(chunkId || '').replace(/-p\d+-c\d+$/, '');
}

function shardLabel(grade, term) {
  return grade.name + ' Term ' + term;
}

async function download(book, pdfPath) {
  if (typeof book.url !== 'string' || !book.url) throw new Error('missing PDF URL');
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const left = remaining(workDeadline);
    if (left <= 0) throw new WorkPaused('Time budget reached');
    const timeout = Math.min(left, 300000);
    const signal = AbortSignal.timeout(timeout);
    try {
      const response = await fetch(book.url, { signal });
      if (!response.ok) {
        if (response.body) await response.body.cancel();
        const error = new Error('HTTP ' + response.status);
        error.permanent = response.status >= 400 && response.status < 500 && ![408, 425, 429].includes(response.status);
        throw error;
      }
      // Bound the entire transfer, not just the wait for the response headers.
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(pdfPath), { signal });
      return;
    } catch (error) {
      if (remaining(workDeadline) <= 0 || (signal.aborted && timeout === left)) throw new WorkPaused('Time budget reached');
      lastError = error;
      if (error.permanent || attempt === 4) break;
      await sleep(Math.max(0, Math.min(attempt * 4000, remaining(workDeadline))));
    }
  }
  throw new Error('download failed: ' + errorLine(lastError));
}

function checkPdf(pdfPath) {
  const head = Buffer.alloc(5);
  const handle = fs.openSync(pdfPath, 'r');
  let size;
  try {
    size = fs.fstatSync(handle).size;
    fs.readSync(handle, head, 0, 5, 0);
  } finally {
    fs.closeSync(handle);
  }
  if (size < 1000 || head.toString() !== '%PDF-') throw new Error('not a PDF (' + size + ' bytes)');
}

async function indexBook(grade, term, book, key, previous) {
  const pdfPath = path.join(temp, 'book.pdf');
  const txtPath = path.join(temp, 'book.txt');
  const record = { key, subject: book.subject, subjectId: book.subjectId || null, language: book.language, file: book.file || null, status: 'failed', pages: 0, chunks: 0, ocrPages: 0, note: '' };
  // Preview runs do not mark a book complete or replace the full shard.
  const source = JSON.stringify([book.url, book.schoolYear, OCR_DPI, OCR_PSM]);
  let progress = previous && previous.key === key && previous.source === source ? previous : null;
  let newPages = 0;
  try {
    await download(book, pdfPath);
    checkPdf(pdfPath);
    await run('pdftotext', ['-layout', '-enc', 'UTF-8', pdfPath, txtPath], { maxMs: 180000 });
    const pages = fs.readFileSync(txtPath, 'utf8').split('\f');
    if (pages[pages.length - 1] === '') pages.pop();
    const pageCount = pages.length;
    const limitPages = ARGS.maxPages > 0 ? Math.min(pageCount, ARGS.maxPages) : pageCount;
    if (!progress || progress.pages.length !== pageCount) {
      progress = { key, source, pages: new Array(pageCount).fill(null) };
    }
    const ocrTargets = [];
    for (let i = 0; i < limitPages && remaining(workDeadline) > 0; i++) {
      if (progress.pages[i] !== null) continue;
      if (pageNeedsOcr(pages[i], book.language)) ocrTargets.push(i);
      else {
        progress.pages[i] = { chunks: makeChunks(pages[i]).filter(text => text.length >= 40) };
        newPages++;
      }
    }
    if (ocrTargets.length && remaining(workDeadline) > 0) {
      const language = await ocrLanguageFor(book.language);
      let cursor = 0;
      const worker = async () => {
        while (cursor < ocrTargets.length && remaining(workDeadline) > 0) {
          const i = ocrTargets[cursor++];
          try {
            const text = await ocrPage(pdfPath, i + 1, language);
            progress.pages[i] = { ocr: true, chunks: makeChunks(text).filter(chunk => chunk.length >= 40) };
          } catch (error) {
            if (error instanceof WorkPaused) return;
            progress.pages[i] = { ocr: true, error: true, chunks: [] };
          }
          newPages++;
        }
      };
      // Wait for every worker before removing the source PDF or writing the checkpoint.
      await Promise.all(Array.from({ length: Math.min(OCR_CONCURRENCY, ocrTargets.length) }, worker));
    }
    const indexedPages = progress.pages.slice(0, limitPages);
    if (indexedPages.some(page => page === null)) return { paused: true, progress, newPages };
    const chunks = [];
    for (let i = 0; i < indexedPages.length; i++) {
      for (const text of indexedPages[i].chunks) {
        chunks.push({
          id: key + '-p' + (i + 1) + '-c' + chunks.length,
          subject: book.subject,
          subjectId: book.subjectId || null,
          language: book.language,
          grade: grade.name,
          gradeId: grade.id,
          term: String(term),
          schoolYear: book.schoolYear || '2026/2027',
          page: i + 1,
          text
        });
      }
    }
    record.pages = limitPages;
    record.chunks = chunks.length;
    record.ocrPages = indexedPages.filter(page => page.ocr).length;
    const ocrErrors = indexedPages.filter(page => page.error).length;
    record.status = chunks.length ? 'ok' : ocrErrors ? 'failed' : 'empty';
    record.note = chunks.length ? (record.ocrPages ? 'OCR used' : 'text layer') : 'no readable text';
    if (ocrErrors) record.note += '; OCR failed on ' + ocrErrors + ' page(s)';
    return { record, chunks };
  } catch (error) {
    if (error instanceof WorkPaused) return { paused: true, progress, newPages };
    // Bad or missing inputs are terminal for automatic runs; --force is an explicit rebuild.
    record.note = errorLine(error);
    return { record, chunks: [] };
  } finally {
    fs.rmSync(pdfPath, { force: true });
    fs.rmSync(txtPath, { force: true });
  }
}

async function buildShard({ grade, term, selected }) {
  const label = shardLabel(grade, term);
  const existing = ARGS.force ? null : readShard(grade.id, term);
  const keys = new Set(selected.map(book => bookKey(grade, term, book)));
  if (keys.size !== selected.length) throw new Error('Duplicate book key in ' + label);
  const finished = new Map();
  for (const record of existing?.books || []) {
    if (keys.has(record.key) && ['ok', 'failed', 'empty'].includes(record.status)) finished.set(record.key, record);
  }
  const chunks = (existing?.chunks || []).filter(chunk => finished.get(chunkBookKey(chunk.id))?.status === 'ok');
  const payload = (inProgress) => ({
    version: SHARD_VERSION,
    parserVersion: PARSER_VERSION,
    grade: grade.name,
    gradeId: grade.id,
    term: String(term),
    generatedAt: new Date().toISOString(),
    bookCount: Array.from(finished.values()).filter(item => item.status === 'ok').length,
    chunkCount: chunks.length,
    books: Array.from(finished.values()),
    chunks,
    ...(inProgress ? { inProgress } : {})
  });
  let attempted = 0;
  for (const book of selected) {
    const key = bookKey(grade, term, book);
    if (finished.has(key)) continue;
    if (remaining(workDeadline) <= 0 || (ARGS.bookLimit && attempted >= ARGS.bookLimit)) break;
    attempted++;
    const result = await indexBook(grade, term, book, key, existing?.inProgress);
    if (result.paused) {
      if (result.newPages && !ARGS.maxPages) {
        const saved = result.progress.pages.filter(page => page !== null).length;
        await persist(payload(result.progress), 'Checkpoint ' + label + ': ' + book.subject + ' (' + saved + '/' + result.progress.pages.length + ' pages)');
        console.log('Checkpoint: ' + label + ' | ' + book.subject + ' | ' + saved + '/' + result.progress.pages.length + ' pages saved');
      }
      break;
    }
    const { record } = result;
    finished.set(key, record);
    for (const chunk of result.chunks) chunks.push(chunk);
    if (!ARGS.maxPages) {
      await persist(payload(), 'Index ' + label + ': ' + finished.size + '/' + selected.length + ' books processed');
    }
    console.log((ARGS.maxPages ? 'Preview' : 'Book') + ': ' + label + ' | ' + book.subject + ' (' + book.language + ') | ' + record.pages + ' pages | ' + record.chunks + ' chunks | OCR ' + (record.ocrPages ? 'yes' : 'no') + ' | ' + record.status + ' (' + record.note + ')');
  }
  const records = Array.from(finished.values());
  const indexed = records.filter(item => item.status === 'ok').length;
  const failed = records.filter(item => item.status === 'failed').length;
  const empty = finished.size - indexed - failed;
  const pending = selected.length - finished.size;
  console.log('RAG_SHARD_SUMMARY=' + JSON.stringify({ gradeId: grade.id, term, books: selected.length, indexed, failed, empty, pending, chunks: chunks.length }));
  return { indexed, failed, empty, pending };
}

async function main() {
  if (ARGS.maxPages && ARGS.commit) throw new Error('--max-pages is a local preview and cannot be used with --commit');
  await initGit();
  books = require('../rag-books.json');
  const wantedGrades = ARGS.grade === 'all' ? GRADES : GRADES.filter(grade => grade.id === ARGS.grade || grade.name.toLowerCase() === ARGS.grade.toLowerCase());
  if (!wantedGrades.length) throw new Error('Unknown --grade: ' + ARGS.grade);
  if (!['all', '1', '2'].includes(ARGS.term)) throw new Error('Unknown --term: ' + ARGS.term);
  const secondaryOne = GRADES[0];
  const plan = [
    { grade: secondaryOne, term: '1' },
    { grade: secondaryOne, term: '2' },
    ...GRADES.slice(1).map(grade => ({ grade, term: '1' })),
    ...GRADES.slice(1).map(grade => ({ grade, term: '2' }))
  ].filter(({ grade, term }) => wantedGrades.includes(grade) && (ARGS.term === 'all' || ARGS.term === term))
    .map(({ grade, term }) => ({ grade, term, selected: books.filter(book => book.grade === grade.name && String(book.term) === term) }))
    .filter(({ selected }) => selected.length);
  let lastComplete;
  let next;
  try {
    for (const shard of plan) {
      const label = shardLabel(shard.grade, shard.term);
      const result = await buildShard(shard);
      if (result.pending) {
        next = label + ' (' + result.pending + (result.pending === 1 ? ' book' : ' books') + ' pending)';
        break;
      }
      lastComplete = label + ' (' + result.indexed + ' indexed, ' + result.failed + ' failed, ' + result.empty + ' empty)';
    }
  } finally {
    if (uncommitted && remaining(deadline) > 100) {
      await commitShard(uncommitted.file, uncommitted.message);
      uncommitted = null;
    }
    await pushPending(2);
  }
  const publication = !ARGS.commit ? (ARGS.maxPages ? 'preview only' : 'local only') : unpushed ? 'WARNING: some commits are local only; a new run cannot resume them' : 'all shard changes published';
  console.log('LOCAL_RAG_BUILD_DONE | ' + (ARGS.maxPages ? 'Preview processed: ' : 'Last complete: ') + (lastComplete || 'none') + ' | Next: ' + (next || 'none') + ' | ' + publication + ' | ' + Math.round((performance.now() - startedAt) / 1000) + 's');
}

main().catch(error => {
  console.error('LOCAL_RAG_BUILD_FAILED:', error.stack || error.message);
  process.exitCode = 1;
}).finally(() => fs.rmSync(temp, { recursive: true, force: true }));
