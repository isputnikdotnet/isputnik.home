// The reader's identity, kept apart so the queue and the engine client can name it
// without loading each other.

/** The pass in item_model_scans (see schema.sql): what a document SAYS. */
export const OCR_PASS = "ocr";

/** The model this server stores text from. It must match what the engine says it
 *  runs (isputnik.faces src/ocr.ts, OCR_MODEL): the id names the weights AND how a
 *  page is prepared and its lines assembled, so when the engine's changes, every
 *  document is read again on the next ordinary pass. */
export const OCR_MODEL = "ppocr-v5-mobile-eslav/1";
