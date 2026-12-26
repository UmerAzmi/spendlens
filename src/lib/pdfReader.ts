import * as pdfjsLib from 'pdfjs-dist';
// Bundle the worker locally so the app stays 100% offline inside Android WebView!
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfTextItem {
  text: string;
  x: number;
  y: number; // top-down coordinate (0 at top of page)
  width: number;
  height: number;
}

export interface PdfRow {
  page: number;
  y: number;
  items: PdfTextItem[];
  text: string;
}

export interface PdfDocumentData {
  pageCount: number;
  rows: PdfRow[];
  fullText: string;
}

export class PdfPasswordError extends Error {
  code: 'NEED_PASSWORD' | 'INCORRECT_PASSWORD';
  constructor(code: 'NEED_PASSWORD' | 'INCORRECT_PASSWORD') {
    super(code === 'NEED_PASSWORD' ? 'This PDF is password protected.' : 'Incorrect password. Please try again.');
    this.name = 'PdfPasswordError';
    this.code = code;
  }
}

/**
 * Extracts positioned text items and groups them into visual horizontal rows.
 * Runs strictly in memory, zero network requests.
 */
export async function extractPdfData(
  buffer: ArrayBuffer,
  password?: string
): Promise<PdfDocumentData> {
  // Clone buffer so retries with a different password never hit a detached ArrayBuffer
  const data = new Uint8Array(buffer.slice(0));

  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    const task = pdfjsLib.getDocument({
      data,
      password: password || undefined,
      useSystemFonts: true,
      disableFontFace: true,
    });
    pdf = await task.promise;
  } catch (err: unknown) {
    const e = err as { name?: string; code?: number; message?: string };
    if (e?.name === 'PasswordException') {
      if (e.code === 1) throw new PdfPasswordError('NEED_PASSWORD');
      throw new PdfPasswordError('INCORRECT_PASSWORD');
    }
    throw err;
  }

  const allRows: PdfRow[] = [];
  const textLines: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();

    const items: PdfTextItem[] = [];
    for (const raw of content.items) {
      if (!('str' in raw)) continue;
      const str = raw.str;
      if (!str || !str.trim()) continue;
      const tx = raw.transform;
      const x = tx[4];
      const y = viewport.height - tx[5]; // convert PDF bottom-up Y to top-down Y
      items.push({
        text: str.trim(),
        x,
        y,
        width: raw.width || 0,
        height: raw.height || Math.abs(tx[3]) || 8,
      });
    }

    // Sort top-to-bottom, then left-to-right
    items.sort((a, b) => a.y - b.y || a.x - b.x);

    // Group items within vertical tolerance into rows
    const rowTolerance = 3.5;
    const pageRows: PdfRow[] = [];
    for (const item of items) {
      const last = pageRows[pageRows.length - 1];
      if (last && Math.abs(last.y - item.y) <= rowTolerance) {
        last.items.push(item);
        // keep average y lightly anchored
      } else {
        pageRows.push({
          page: p,
          y: item.y,
          items: [item],
          text: '',
        });
      }
    }

    for (const r of pageRows) {
      r.items.sort((a, b) => a.x - b.x);
      r.text = r.items.map((i) => i.text).join(' ');
      allRows.push(r);
      textLines.push(r.text);
    }
  }

  await pdf.destroy();

  return {
    pageCount: allRows.length > 0 ? Math.max(...allRows.map((r) => r.page)) : 0,
    rows: allRows,
    fullText: textLines.join('\n'),
  };
}
