// Build a local, page-aware curriculum index from the official PDF list.
//
// Output: one shard per grade and term, data/rag/<gradeId>-t<term>.json, so the API can load
// only the grade a student is asking about and can never mix grades together.
//
// Usage:
//   node scripts/build-local-rag.js --grade sec1 --term 1
//   node scripts/build-local-rag.js --grade all --time-budget-minutes 330 --commit
//
// Every finished book is written to the shard and (with --commit) pushed straight away, so a
// job that hits its time limit keeps everything it finished and the next run resumes from there.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const books = require('../rag-books.json');

const PARSER_VERSION = 4;
const SHARD_VERSION = 2;
const MAX_CHARS = 1400;
const OVERLAP = 180;
const OCR_DPI = process.env.OCR_DPI || '200';
const OCR_PSM = process.env.OCR_PSM || '6';
const OCR_CONCURRENCY = Math.max(1, Number(process.env.OCR_CONCURRENCY || 4));
const OCR_LANG = { Arabic: 'ara+eng', English: 'eng', French: 'fra+eng', Spanish: 'spa+eng', German: 'deu+eng', Italian: 'ita+eng' };

const GRADES = [
  { id: 'p4', name: 'Primary 4' },
  { id: 'p5', name: 'Primary 5' },
  { id: 'p6', name: 'Primary 6' },
  { id: 'prep1', name: 'Preparatory 1' },
  { id: 'prep2', name: 'Preparatory 2' },
  { id: 'prep3', name: 'Preparatory 3' },
  { id: 'sec1', name: 'Secondary 1' },
  { id: 'sec2', name: 'Secondary 2' }
];

function parseArgs(argv) {
  const args = { grade: 'all', term: 'all', commit: false, timeBudgetMinutes: 0, bookLimit: 0, maxPages: 0, force: false };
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
const startedAt = Date.now();
const deadline = ARGS.timeBudgetMinutes > 0 ? startedAt + ARGS.timeBudgetMinutes * 60000 : 0;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studydesk-rag-'));
const ragDir = path.join(__dirname, '..', 'data', 'rag');

function run(command, args, options) {
  return execFileSync(command, args, Object.assign({ encoding: 'utf8', maxBuffer: 40 * 1024 * 1024 }, options || {}));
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

function ocrPage(pdfPath, pageNumber, language) {
  const prefix = path.join(temp, 'ocr-' + process.pid + '-' + pageNumber);
  run('pdftoppm', ['-f', String(pageNumber), '-l', String(pageNumber), '-r', OCR_DPI, '-singlefile', '-png', pdfPath, prefix]);
  const imagePath = prefix + '.png';
  try {
    return run('tesseract', [imagePath, 'stdout', '-l', language, '--psm', OCR_PSM]);
  } finally {
    try { fs.unlinkSync(imagePath); } catch (_) {}
  }
}

let installedLangs = null;
function tesseractLangs() {
  if (installedLangs) return installedLangs;
  try {
    const listing = run('tesseract', ['--list-langs']);
    installedLangs = new Set(listing.split('\n').map(line => line.trim()).filter(Boolean).filter(line => !line.startsWith('List of')));
  } catch (error) {
    installedLangs = new Set(['eng']);
  }
  return installedLangs;
}

// OCR must not silently fall back to English on an Arabic book: that only produces noise.
function ocrLanguageFor(language) {
  const wanted = (OCR_LANG[language] || 'eng').split('+');
  const available = wanted.filter(code => tesseractLangs().has(code));
  const primary = wanted[0];
  if (!available.length || !available.includes(primary)) {
    throw new Error('OCR data for ' + primary + ' is not installed (have: ' + [...tesseractLangs()].join(',') + ')');
  }
  if (available.length !== wanted.length) console.warn('  OCR data missing for ' + wanted.filter(code => !available.includes(code)).join(',') + '; using ' + available.join('+'));
  return available.join('+');
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length || 1)).fill(0).map(async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

function shardFile(gradeId, term) {
  return path.join(ragDir, gradeId + '-t' + term + '.json');
}

function readShard(gradeId, term) {
  try {
    const payload = JSON.parse(fs.readFileSync(shardFile(gradeId, term), 'utf8'));
    if (payload && payload.parserVersion === PARSER_VERSION && Array.isArray(payload.chunks)) return payload;
    return null;
  } catch (error) {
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

function gitCommitAndPush(file, message) {
  if (!ARGS.commit) return;
  try {
    try { run('git', ['config', 'user.name', 'github-actions[bot]']); } catch (_) {}
    try { run('git', ['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com']); } catch (_) {}
    run('git', ['add', file]);
    if (!run('git', ['status', '--porcelain', file]).trim()) return;
    run('git', ['commit', '-m', message]);
  } catch (error) {
    console.warn('Could not commit ' + path.basename(file) + ': ' + error.message);
    return;
  }
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      run('git', ['push']);
      console.log('Pushed ' + path.basename(file) + ' (attempt ' + attempt + ').');
      return;
    } catch (error) {
      console.warn('Push attempt ' + attempt + '/5 failed: ' + String(error.message).split('\n')[0]);
      try { run('git', ['pull', '--rebase', '--autostash']); } catch (_) {}
      execFileSync('sleep', [String(attempt * 3)]);
    }
  }
  console.error('Gave up pushing ' + path.basename(file) + ' after 5 attempts.');
}

function chunkBookKey(chunkId) {
  return String(chunkId || '').replace(/-p\d+-c\d+$/, '');
}

function booksFor(grade, term) {
  return books.filter(book => book.grade === grade.name && String(book.term) === String(term));
}

async function buildShard(grade, term) {
  const selected = booksFor(grade, term);
  if (!selected.length) return null;
  const existing = ARGS.force ? null : readShard(grade.id, term);
  const finished = new Map();
  const keptChunks = [];
  if (existing) {
    for (const book of existing.books || []) finished.set(book.key, book);
    for (const chunk of existing.chunks || []) {
      if (finished.has(chunkBookKey(chunk.id))) keptChunks.push(chunk);
    }
    if (finished.size) console.log('[' + grade.id + '-t' + term + '] Resuming: ' + finished.size + ' book(s) already indexed.');
  }

  const chunks = keptChunks.slice();
  const bookRecords = (existing && existing.books ? existing.books.slice() : []).filter(record => finished.has(record.key));
  let downloaded = 0;
  let skippedForTime = 0;

  for (let index = 0; index < selected.length; index++) {
    const book = selected[index];
    const key = [grade.id, term, slug(book.subjectId || book.subject), slug(book.language)].join('-');
    if (finished.has(key)) continue;
    if (deadline && Date.now() > deadline) {
      skippedForTime = selected.length - index;
      console.log('Time budget reached; ' + skippedForTime + ' book(s) left for the next run.');
      break;
    }
    if (ARGS.bookLimit && downloaded >= ARGS.bookLimit) {
      skippedForTime = selected.length - index;
      break;
    }
    downloaded++;
    console.log('[' + grade.id + '-t' + term + ' ' + (index + 1) + '/' + selected.length + '] ' + book.subject + ' (' + book.sizeMB + 'MB)');
    const pdfPath = path.join(temp, 'book.pdf');
    const record = { key, subject: book.subject, subjectId: book.subjectId || null, language: book.language, file: book.file || null, status: 'failed', pages: 0, chunks: 0, ocrPages: 0, note: '' };
    try {
      let response = null;
      let lastError = null;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          response = await fetch(book.url, { signal: AbortSignal.timeout(300000) });
          if (!response.ok) throw new Error('HTTP ' + response.status);
          break;
        } catch (error) {
          lastError = error;
          console.warn('Download attempt ' + attempt + '/4 failed: ' + error.message);
          if (attempt < 4) await sleep(attempt * 4000);
        }
      }
      if (!response || !response.ok) throw new Error('download failed: ' + (lastError ? lastError.message : 'unknown'));
      // Stream to disk: some ministry books are over 1GB and must not be held in memory.
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(pdfPath));
      const stat = fs.statSync(pdfPath);
      const head = Buffer.alloc(5);
      const handle = fs.openSync(pdfPath, 'r');
      try { fs.readSync(handle, head, 0, 5, 0); } finally { fs.closeSync(handle); }
      if (stat.size < 1000 || head.toString() !== '%PDF-') throw new Error('not a PDF (' + stat.size + ' bytes)');
      const txtPath = path.join(temp, 'book.txt');
      run('pdftotext', ['-layout', '-enc', 'UTF-8', pdfPath, txtPath]);
      const pages = fs.readFileSync(txtPath, 'utf8').split('\f');
      const pageCount = Math.max(0, pages.length - (pages[pages.length - 1] === '' ? 1 : 0));
      const limitPages = ARGS.maxPages > 0 ? Math.min(pageCount, ARGS.maxPages) : pageCount;
      const pageTexts = new Array(limitPages);
      const ocrTargets = [];
      for (let pageIndex = 0; pageIndex < limitPages; pageIndex++) {
        const pageText = pages[pageIndex] || '';
        if (pageNeedsOcr(pageText, book.language)) ocrTargets.push(pageIndex + 1);
        else pageTexts[pageIndex] = pageText;
      }
      if (ocrTargets.length) {
        const language = ocrLanguageFor(book.language);
        console.log('  OCR ' + ocrTargets.length + '/' + limitPages + ' pages (' + language + ', ' + OCR_DPI + 'dpi)');
        await mapPool(ocrTargets, OCR_CONCURRENCY, async pageNumber => {
          try {
            pageTexts[pageNumber - 1] = ocrPage(pdfPath, pageNumber, language);
          } catch (error) {
            pageTexts[pageNumber - 1] = '';
          }
        });
      }
      let added = 0;
      for (let pageIndex = 0; pageIndex < limitPages; pageIndex++) {
        for (const text of makeChunks(pageTexts[pageIndex] || '')) {
          if (text.length < 40) continue;
          chunks.push({
            id: key + '-p' + (pageIndex + 1) + '-c' + added,
            subject: book.subject,
            subjectId: book.subjectId || null,
            language: book.language,
            grade: grade.name,
            gradeId: grade.id,
            term: String(term),
            schoolYear: book.schoolYear || '2026/2027',
            page: pageIndex + 1,
            text
          });
          added++;
        }
      }
      record.status = 'ok';
      record.pages = limitPages;
      record.chunks = added;
      record.ocrPages = ocrTargets.length;
      record.note = ocrTargets.length ? 'OCR used for ' + ocrTargets.length + ' page(s)' : 'text layer';
      if (!added) { record.status = 'empty'; record.note = 'no readable text'; }
      console.log('  ' + record.pages + ' pages, ' + added + ' chunks, ' + record.note);
    } catch (error) {
      record.note = String(error.message || error).slice(0, 200);
      console.warn('  FAILED: ' + record.note);
    } finally {
      try { fs.unlinkSync(pdfPath); } catch (_) {}
    }
    bookRecords.push(record);
    if (record.status === 'ok') finished.set(key, record);
    const payload = {
      version: SHARD_VERSION,
      parserVersion: PARSER_VERSION,
      grade: grade.name,
      gradeId: grade.id,
      term: String(term),
      generatedAt: new Date().toISOString(),
      bookCount: bookRecords.filter(item => item.status === 'ok').length,
      chunkCount: chunks.length,
      books: bookRecords,
      chunks
    };
    const file = writeShard(payload);
    gitCommitAndPush(file, 'Index ' + grade.name + ' term ' + term + ': ' + bookRecords.filter(item => item.status === 'ok').length + '/' + selected.length + ' books');
    const sizeMb = (fs.statSync(file).size / (1024 * 1024)).toFixed(2);
    console.log('  Saved ' + path.basename(file) + ' (' + chunks.length + ' chunks, ' + sizeMb + 'MB)');
  }

  const finalPayload = {
    version: SHARD_VERSION,
    parserVersion: PARSER_VERSION,
    grade: grade.name,
    gradeId: grade.id,
    term: String(term),
    generatedAt: new Date().toISOString(),
    bookCount: bookRecords.filter(item => item.status === 'ok').length,
    chunkCount: chunks.length,
    books: bookRecords,
    chunks
  };
  const file = writeShard(finalPayload);
  gitCommitAndPush(file, 'Finish ' + grade.name + ' term ' + term + ' shard (' + finalPayload.bookCount + '/' + selected.length + ' books)');
  const ok = bookRecords.filter(item => item.status === 'ok').length;
  const failed = bookRecords.filter(item => item.status === 'failed').length;
  console.log('RAG_SHARD_SUMMARY=' + JSON.stringify({ gradeId: grade.id, term: String(term), books: selected.length, indexed: ok, failed, pending: Math.max(0, selected.length - ok - failed), chunks: chunks.length, bytes: fs.statSync(file).size, skippedForTime }));
  return { file, ok, failed, chunks: chunks.length, selected: selected.length };
}

(async () => {
  const wantedGrades = ARGS.grade === 'all'
    ? GRADES
    : GRADES.filter(grade => grade.id === ARGS.grade || grade.name.toLowerCase() === String(ARGS.grade).toLowerCase());
  if (!wantedGrades.length) throw new Error('Unknown --grade: ' + ARGS.grade);
  const wantedTerms = ARGS.term === 'all' ? ['1', '2'] : [String(ARGS.term)];
  for (const grade of wantedGrades) {
    for (const term of wantedTerms) {
      if (deadline && Date.now() > deadline) {
        console.log('Time budget reached before ' + grade.id + '-t' + term + '; stopping.');
        break;
      }
      await buildShard(grade, term);
    }
  }
  console.log('LOCAL_RAG_BUILD_DONE in ' + Math.round((Date.now() - startedAt) / 1000) + 's');
})().catch(error => {
  console.error('LOCAL_RAG_BUILD_FAILED:', error.stack || error.message);
  process.exit(1);
});
