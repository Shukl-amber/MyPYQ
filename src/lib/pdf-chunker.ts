import { PDFDocument } from "pdf-lib";

export interface PdfChunk {
  index: number;
  pageNumbers: number[]; // 1-based original PDF page numbers in this chunk
  base64: string;
}

/**
 * Parses a human page range like "1-6" or "1-4, 7, 9-10" into sorted unique
 * 1-based page numbers clamped to [1, totalPages]. Empty input returns all pages.
 */
export function parsePageRange(rangeInput: string, totalPages: number): number[] {
  const trimmed = rangeInput.trim();
  if (!trimmed) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages = new Set<number>();
  for (const token of trimmed.split(",")) {
    const part = token.trim();
    if (!part) continue;
    const rangeMatch = /^(\d+)\s*[-–]\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      const a = Math.max(1, Number.parseInt(rangeMatch[1], 10));
      const b = Math.min(totalPages, Number.parseInt(rangeMatch[2], 10));
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      for (let p = start; p <= end; p++) pages.add(p);
    } else if (/^\d+$/.test(part)) {
      const p = Number.parseInt(part, 10);
      if (p >= 1 && p <= totalPages) pages.add(p);
    }
  }

  if (pages.size === 0) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  return [...pages].sort((a, b) => a - b);
}

/**
 * Splits selected pages of a PDF into non-overlapping batches (default 2 pages)
 * to minimize duplicate input tokens, plus allows extracting an explicit
 * boundary pair on demand.
 */
export async function splitPdfPages(
  pdfBuffer: Buffer,
  options: {
    pagesPerChunk?: number;
    pageRange?: string;
  } = {}
): Promise<{ totalPages: number; selectedPages: number[]; chunks: PdfChunk[] }> {
  const srcDoc = await PDFDocument.load(pdfBuffer);
  const totalPages = srcDoc.getPageCount();
  const pagesPerChunk = options.pagesPerChunk ?? 2;
  const selectedPages = parsePageRange(options.pageRange ?? "", totalPages);

  if (selectedPages.length <= pagesPerChunk && selectedPages.length === totalPages) {
    return {
      totalPages,
      selectedPages,
      chunks: [
        {
          index: 0,
          pageNumbers: selectedPages,
          base64: pdfBuffer.toString("base64"),
        },
      ],
    };
  }

  const chunks: PdfChunk[] = [];
  for (let i = 0; i < selectedPages.length; i += pagesPerChunk) {
    const slice = selectedPages.slice(i, i + pagesPerChunk);
    const subDoc = await PDFDocument.create();
    const copied = await subDoc.copyPages(
      srcDoc,
      slice.map((p) => p - 1)
    );
    for (const page of copied) subDoc.addPage(page);
    const bytes = await subDoc.save();
    chunks.push({
      index: chunks.length,
      pageNumbers: slice,
      base64: Buffer.from(bytes).toString("base64"),
    });
  }

  return { totalPages, selectedPages, chunks };
}

export async function buildPdfSlice(
  pdfBuffer: Buffer,
  pageNumbers: number[]
): Promise<PdfChunk> {
  const srcDoc = await PDFDocument.load(pdfBuffer);
  const subDoc = await PDFDocument.create();
  const copied = await subDoc.copyPages(
    srcDoc,
    pageNumbers.map((p) => p - 1)
  );
  for (const page of copied) subDoc.addPage(page);
  const bytes = await subDoc.save();
  return {
    index: -1,
    pageNumbers,
    base64: Buffer.from(bytes).toString("base64"),
  };
}
