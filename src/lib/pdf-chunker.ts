import "server-only";
import { PDFDocument } from "pdf-lib";

export interface PdfChunk {
  index: number;
  startPage: number; // 1-based
  endPage: number; // 1-based
  base64: string;
}

/**
 * Splits a PDF buffer into overlapping page windows so dense multi-column
 * 100-question papers don't get truncated or have sections skipped by Gemini.
 */
export async function splitPdfIntoChunks(
  pdfBuffer: Buffer,
  pagesPerChunk = 3,
  overlapPages = 1
): Promise<{ totalPages: number; chunks: PdfChunk[] }> {
  const srcDoc = await PDFDocument.load(pdfBuffer);
  const totalPages = srcDoc.getPageCount();

  if (totalPages <= pagesPerChunk) {
    return {
      totalPages,
      chunks: [
        {
          index: 0,
          startPage: 1,
          endPage: totalPages,
          base64: pdfBuffer.toString("base64"),
        },
      ],
    };
  }

  const stride = Math.max(1, pagesPerChunk - overlapPages);
  const chunks: PdfChunk[] = [];

  for (let start = 0; start < totalPages; start += stride) {
    const end = Math.min(totalPages, start + pagesPerChunk);
    const subDoc = await PDFDocument.create();
    const indices = Array.from({ length: end - start }, (_, k) => start + k);
    const copiedPages = await subDoc.copyPages(srcDoc, indices);
    for (const page of copiedPages) {
      subDoc.addPage(page);
    }
    const bytes = await subDoc.save();
    chunks.push({
      index: chunks.length,
      startPage: start + 1,
      endPage: end,
      base64: Buffer.from(bytes).toString("base64"),
    });

    if (end >= totalPages) break;
  }

  return { totalPages, chunks };
}
