// StudyDesk RAG Indexer
// Resume-safe, duplicate-aware, with retries.

const books = require('../rag-books.json');

const key = process.env.GEMINI_API_KEY;
const store = process.env.GEMINI_FILE_SEARCH_STORE;

if (!key) throw new Error('Missing GEMINI_API_KEY');
if (!store) throw new Error('Missing GEMINI_FILE_SEARCH_STORE');

const base = 'https://generativelanguage.googleapis.com/v1beta';
const uploadBase = 'https://generativelanguage.googleapis.com/upload/v1beta';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function displayName(book) {
  return `${book.subject} — ${book.grade} — Term ${book.term}`;
}

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();

  let data = {};
  try {
    data = JSON.parse(text);
  } catch {}

  if (!response.ok) {
    const error = new Error(
      data.error?.message || text || `HTTP ${response.status}`
    );

    error.status = response.status;
    throw error;
  }

  return data;
}

// Get all indexed documents.
async function getDocuments() {
  const documents = [];
  let pageToken = '';

  do {
    const params = new URLSearchParams({
      key,
      pageSize: '20'
    });

    if (pageToken) params.set('pageToken', pageToken);

    const data = await request(
      `${base}/${store}/documents?${params}`
    );

    documents.push(...(data.documents || []));
    pageToken = data.nextPageToken || '';

  } while (pageToken);

  return documents;
}

// Check whether a book is already indexed.
async function checkBook(book) {
  const documents = await getDocuments();

  return documents.find(
    doc => doc.displayName === displayName(book)
  );
}

// Upload one book.
async function uploadOnce(book, index) {
  console.log(
    `[${index + 1}/${books.length}] Downloading ${book.subject}`
  );

  const download = await fetch(book.url);

  if (!download.ok) {
    throw new Error(
      `Download failed: ${book.subject} HTTP ${download.status}`
    );
  }

  const bytes = Buffer.from(await download.arrayBuffer());

  if (
    bytes.length < 1000 ||
    bytes.subarray(0, 5).toString() !== '%PDF-'
  ) {
    throw new Error(`Invalid PDF: ${book.subject}`);
  }

  // Start resumable upload.
  const start = await fetch(
    `${uploadBase}/${store}:uploadToFileSearchStore?key=${key}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(bytes.length),
        'X-Goog-Upload-Header-Content-Type': 'application/pdf',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        displayName: displayName(book),
        customMetadata: [
          { key: 'subject', stringValue: book.subject },
          { key: 'language', stringValue: book.language },
          { key: 'grade', stringValue: book.grade },
          { key: 'term', stringValue: book.term },
          { key: 'school_year', stringValue: '2026-2027' }
        ]
      })
    }
  );

  if (!start.ok) {
    const error = new Error(await start.text());
    error.status = start.status;
    throw error;
  }

  const uploadUrl = start.headers.get('x-goog-upload-url');

  if (!uploadUrl) {
    throw new Error('Missing upload URL');
  }

  // Upload and finalize.
  let operation = await request(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(bytes.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
      'Content-Type': 'application/pdf'
    },
    body: bytes
  });

  // Wait for indexing.
  for (let i = 0; operation.name && !operation.done && i < 120; i++) {
    await sleep(5000);

    operation = await request(
      `${base}/${operation.name}?key=${key}`
    );
  }

  if (operation.error) {
    throw new Error(JSON.stringify(operation.error));
  }

  if (operation.done === false) {
    throw new Error(`Indexing timeout: ${book.subject}`);
  }

  console.log(`Indexed successfully: ${book.subject}`);
}

// Retry with exponential backoff.
async function uploadWithRetry(book, index) {
  for (let attempt = 0; attempt < 4; attempt++) {

    // Avoid duplicate uploads.
    const existing = await checkBook(book);

    if (existing) {
      if (existing.state === 'STATE_ACTIVE') {
        console.log(`Already indexed, skipping: ${book.subject}`);
        return;
      }

      throw new Error(
        `Document already exists but is not ACTIVE: ${book.subject}. State: ${existing.state}`
      );
    }

    try {
      await uploadOnce(book, index);
      return;

    } catch (error) {

      // Check whether Google completed the upload despite an error.
      const existingAfterError = await checkBook(book);

      if (existingAfterError?.state === 'STATE_ACTIVE') {
        console.log(`Upload completed: ${book.subject}`);
        return;
      }

      if (existingAfterError) {
        throw new Error(
          `Document needs review: ${book.subject}, state: ${existingAfterError.state}`
        );
      }

      if (
        error.status &&
        ![408, 429, 500, 502, 503, 504].includes(error.status)
      ) {
        throw error;
      }

      if (attempt === 3) throw error;

      const delay = Math.min(3000 * (2 ** attempt), 30000);

      console.log(
        `Retry ${attempt + 1}/3 for ${book.subject} after ${delay}ms`
      );

      await sleep(delay);
    }
  }
}

// Main process.
(async () => {
  console.log('StudyDesk RAG indexing started.');
  console.log('Using existing store:', store);

  for (let i = 0; i < books.length; i++) {
    await uploadWithRetry(books[i], i);
  }

  const documents = await getDocuments();

  console.log('\nRAG indexing process finished.');
  console.log('Store:', store);
  console.log('Indexed documents:', documents.length);
  console.log('Expected curriculum books:', books.length);

})().catch(error => {
  console.error('\nRAG INDEXING FAILED:', error);
  process.exit(1);
});
