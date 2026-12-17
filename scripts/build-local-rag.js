// Build a local, page-aware curriculum index from the official PDF list.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const books = require('../rag-books.json');

const output = path.join(__dirname, '..', 'data', 'curriculum-index.json');
const cacheDir = path.join(__dirname, '..', 'data', 'rag-books');
const PARSER_VERSION = 3;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studydesk-rag-'));
const MAX_CHARS = 1400;
const OVERLAP = 180;
const OCR_LANG = { Arabic: 'ara+eng', English: 'eng', French: 'fra+eng', Spanish: 'spa+eng', German: 'deu+eng', Italian: 'ita+eng' };

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
}

function ocrPage(pdfPath, pageNumber, tempDir, language) {
  const imagePrefix = path.join(tempDir, 'ocr-page-' + pageNumber);
  run('pdftoppm', ['-f', String(pageNumber), '-l', String(pageNumber), '-r', '170', '-singlefile', '-png', pdfPath, imagePrefix]);
  const imagePath = imagePrefix + '.png';
  try {
    return run('tesseract', [imagePath, 'stdout', '-l', language, '--psm', '6']);
  } finally {
    try { fs.unlinkSync(imagePath); } catch (_) {}
  }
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
  const paragraphs = text.split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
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

(async () => {
  const chunks = [];
  fs.mkdirSync(cacheDir, { recursive: true });
  for (let i = 0; i < books.length; i++) {
    const book = books[i];
    const bookKey = [book.grade, book.term, book.subjectId || book.subject, book.language].join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const cachePath = path.join(cacheDir, bookKey + '.json');
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ ...book, parserVersion: PARSER_VERSION })).digest('hex');
    if (fs.existsSync(cachePath)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        if (cached.fingerprint === fingerprint && Array.isArray(cached.chunks)) {
          chunks.push(...cached.chunks);
          console.log('[' + (i + 1) + '/' + books.length + '] Reusing cached ' + book.subject + ': ' + cached.chunks.length + ' chunks.');
          continue;
        }
      } catch (error) {
        console.warn('Ignoring invalid cache for ' + book.subject + ': ' + error.message);
      }
    }
    const bookChunks = [];
    const pdfPath = path.join(temp, 'book-' + i + '.pdf');
    const txtPath = path.join(temp, 'book-' + i + '.txt');
    console.log('[' + (i + 1) + '/' + books.length + '] Downloading ' + book.subject);
    let response;
    let lastDownloadError;
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        response = await fetch(book.url, { signal: AbortSignal.timeout(120000) });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        break;
      } catch (error) {
        lastDownloadError = error;
        console.warn('Download attempt ' + attempt + '/5 failed for ' + book.subject + ': ' + error.message);
        if (attempt < 5) await new Promise(resolve => setTimeout(resolve, attempt * 5000));
      }
    }
    if (!response || !response.ok) throw new Error('Download failed for ' + book.subject + ' after 5 attempts: ' + (lastDownloadError?.message || 'unknown error'));
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 1000 || bytes.subarray(0, 5).toString() !== '%PDF-') {
      throw new Error('Invalid PDF for ' + book.subject);
    }
    fs.writeFileSync(pdfPath, bytes);
    run('pdftotext', ['-layout', '-enc', 'UTF-8', pdfPath, txtPath]);
    const pages = fs.readFileSync(txtPath, 'utf8').split('\f');
    let added = 0;
    const pageCount = Math.max(0, pages.length - (pages[pages.length - 1] === '' ? 1 : 0));
    const bookTemp = path.join(temp, 'ocr-' + i);
    fs.mkdirSync(bookTemp, { recursive: true });
    let usedOcr = false;
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
      let pageText = pages[pageIndex] || '';
      const normalizedPageText = normalizeText(pageText);
      // Some PDFs contain broken font encodings that produce plenty of characters
      // but unusable text. Detect control/replacement characters and OCR those pages too.
      // Detect actual control/replacement characters, not the literal characters "\\u".
      const suspiciousChars = (pageText.match(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g) || []).length;
      const suspiciousRatio = suspiciousChars / Math.max(1, pageText.length);
      // Arabic PDFs with broken embedded fonts can yield long but unreadable Latin/glyph text.
      const arabicChars = (pageText.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || []).length;
      const needsArabicOcr = book.language === 'Arabic' && normalizedPageText.length >= 80 && arabicChars < 8;
      if (normalizedPageText.length < 40 || suspiciousChars >= 2 || suspiciousRatio > 0.002 || needsArabicOcr) {
        const language = OCR_LANG[book.language] || 'eng';
        try {
          pageText = ocrPage(pdfPath, pageIndex + 1, bookTemp, language);
          usedOcr = true;
        } catch (error) {
          console.warn('OCR failed for ' + book.subject + ' page ' + (pageIndex + 1) + ': ' + error.message);
          pageText = '';
        }
      }
      for (const text of makeChunks(pageText)) {
        if (text.length < 40) continue;
        bookChunks.push({
          id: bookKey + '-p' + (pageIndex + 1) + '-c' + added,
          subject: book.subject,
          language: book.language,
          grade: book.grade,
          term: book.term,
          schoolYear: book.schoolYear || '2026/2027',
          subjectId: book.subjectId || null,
          page: pageIndex + 1,
          text
        });
        added++;
      }
    }
    const bookPayload = {
      fingerprint,
      parserVersion: PARSER_VERSION,
      subject: book.subject,
      grade: book.grade,
      term: book.term,
      language: book.language,
      schoolYear: book.schoolYear || '2026/2027',
      pageCount,
      chunkCount: bookChunks.length,
      chunks: bookChunks
    };
    const cacheTemp = cachePath + '.tmp';
    fs.writeFileSync(cacheTemp, JSON.stringify(bookPayload));
    fs.renameSync(cacheTemp, cachePath);
    chunks.push(...bookChunks);
    console.log('Extracted ' + pageCount + ' pages; added ' + added + ' chunks.' + (usedOcr ? ' (OCR fallback used)' : '') + ' Saved cache: ' + bookKey);
  }

  fs.mkdirSync(path.dirname(output), { recursive: true });
  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'Official Egyptian Ministry curriculum PDFs',
    bookCount: books.length,
    chunkCount: chunks.length,
    chunks
  };
  fs.writeFileSync(output, JSON.stringify(payload));
  console.log('LOCAL_RAG_INDEX_READY=' + chunks.length + ' chunks');
  console.log('INDEX_BYTES=' + fs.statSync(output).size);
})().catch(error => {
  console.error('LOCAL_RAG_BUILD_FAILED:', error.stack || error.message);
  process.exit(1);
});
