// Build a local, page-aware curriculum index from the official PDF list.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const books = require('../rag-books.json');

const output = path.join(__dirname, '..', 'data', 'curriculum-index.json');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studydesk-rag-'));
const MAX_CHARS = 1400;
const OVERLAP = 180;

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
  for (let i = 0; i < books.length; i++) {
    const book = books[i];
    const pdfPath = path.join(temp, 'book-' + i + '.pdf');
    const txtPath = path.join(temp, 'book-' + i + '.txt');
    console.log('[' + (i + 1) + '/' + books.length + '] Downloading ' + book.subject);
    const response = await fetch(book.url);
    if (!response.ok) throw new Error('Download failed for ' + book.subject + ': HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 1000 || bytes.subarray(0, 5).toString() !== '%PDF-') {
      throw new Error('Invalid PDF for ' + book.subject);
    }
    fs.writeFileSync(pdfPath, bytes);
    execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', pdfPath, txtPath]);
    const pages = fs.readFileSync(txtPath, 'utf8').split('\f');
    let added = 0;
    pages.forEach((pageText, pageIndex) => {
      for (const text of makeChunks(pageText)) {
        if (text.length < 40) continue;
        chunks.push({
          id: book.subject.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-p' + (pageIndex + 1) + '-c' + added,
          subject: book.subject,
          language: book.language,
          grade: book.grade,
          term: book.term,
          schoolYear: '2026-2027',
          page: pageIndex + 1,
          text
        });
        added++;
      }
    });
    console.log('Extracted ' + pages.length + ' pages; added ' + added + ' chunks.');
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
