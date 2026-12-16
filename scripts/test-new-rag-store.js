// Diagnostic only: create a NEW File Search Store and import ONE curriculum PDF.
// Does not read, overwrite, or delete the production store.
const { GoogleGenAI } = require('@google/genai');

const key = process.env.GEMINI_API_KEY;
if (!key) throw new Error('Missing GEMINI_API_KEY');

const ai = new GoogleGenAI({ apiKey: key });
const book = {
  subject: 'English First Language',
  url: 'https://elearnningcontent.blob.core.windows.net/elearnningcontent/2026_2027/Secondry/Secondry1/Term1/StudentBook/English_1sec_t1.pdf'
};

(async () => {
  console.log('Creating a separate diagnostic File Search Store...');
  const created = await ai.fileSearchStores.create({
    config: { displayName: 'StudyDesk diagnostic test - single PDF' }
  });
  const storeName = created.name;
  if (!storeName) throw new Error('Google did not return the new store name.');
  console.log('DIAGNOSTIC_STORE=' + storeName);

  console.log('Downloading one official curriculum PDF...');
  const response = await fetch(book.url);
  if (!response.ok) throw new Error('PDF download failed: HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1000 || bytes.subarray(0, 5).toString() !== '%PDF-') {
    throw new Error('Downloaded file is not a valid PDF.');
  }
  console.log('PDF downloaded and validated: ' + bytes.length + ' bytes.');

  console.log('Uploading PDF to Gemini Files API...');
  const uploaded = await ai.files.upload({
    file: new Blob([bytes], { type: 'application/pdf' }),
    config: { mimeType: 'application/pdf', displayName: 'StudyDesk diagnostic - English First Language' }
  });
  if (!uploaded?.name) throw new Error('Files API upload returned no file name.');
  console.log('FILES_API_UPLOAD=SUCCESS');

  console.log('Importing the PDF into the NEW diagnostic store...');
  let operation = await ai.fileSearchStores.importFile({
    fileSearchStoreName: storeName,
    fileName: uploaded.name
  });
  if (!operation?.name) throw new Error('Import returned no operation name.');

  for (let i = 0; !operation.done && i < 120; i++) {
    await new Promise(resolve => setTimeout(resolve, 5000));
    operation = await ai.operations.get({ operation });
  }
  if (operation.error) throw new Error('File Search import failed: ' + JSON.stringify(operation.error));
  if (!operation.done) throw new Error('Import timed out after 10 minutes.');

  console.log('DIAGNOSTIC_IMPORT=SUCCESS');
  console.log('Keep the old production store unchanged. The new store is ready for a separate validation step.');
})().catch(error => {
  console.error('DIAGNOSTIC_TEST_FAILED:', error.stack || error.message);
  process.exit(1);
});
