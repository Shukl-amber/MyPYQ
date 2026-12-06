"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

export interface LoadedPdfHelper {
  numPages: number;
  renderPage: (
    pageNumber: number,
    canvas: HTMLCanvasElement,
    scale?: number
  ) => Promise<void>;
  cropNormalizedBox: (
    pageNumber: number,
    box: [number, number, number, number]
  ) => Promise<string | null>;
}

function canvasToCompressedDataUrl(canvas: HTMLCanvasElement): string {
  const maxWidth = 760;
  let outputCanvas = canvas;

  if (canvas.width > maxWidth) {
    const ratio = maxWidth / canvas.width;
    const resized = document.createElement("canvas");
    resized.width = maxWidth;
    resized.height = Math.round(canvas.height * ratio);
    const rCtx = resized.getContext("2d");
    if (rCtx) {
      rCtx.drawImage(canvas, 0, 0, resized.width, resized.height);
      outputCanvas = resized;
    }
  }

  const webp = outputCanvas.toDataURL("image/webp", 0.82);
  if (webp.startsWith("data:image/webp")) return webp;
  return outputCanvas.toDataURL("image/png");
}

export async function loadPdfHelper(file: File): Promise<LoadedPdfHelper> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const bytes = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  const pdfDoc: PDFDocumentProxy = await loadingTask.promise;

  const pageCanvasCache = new Map<number, HTMLCanvasElement>();

  async function renderPage(
    pageNumber: number,
    canvas: HTMLCanvasElement,
    scale = 2.0
  ) {
    const clampedPage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
    const page = await pdfDoc.getPage(clampedPage);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;
  }

  async function getCachedPageCanvas(pageNumber: number) {
    const clamped = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
    const existing = pageCanvasCache.get(clamped);
    if (existing) return existing;

    const offscreen = document.createElement("canvas");
    await renderPage(clamped, offscreen, 2.0);
    pageCanvasCache.set(clamped, offscreen);
    return offscreen;
  }

  async function cropNormalizedBox(
    pageNumber: number,
    box: [number, number, number, number]
  ): Promise<string | null> {
    const [rawYmin, rawXmin, rawYmax, rawXmax] = box;
    if (
      !Number.isFinite(rawYmin) ||
      !Number.isFinite(rawXmin) ||
      !Number.isFinite(rawYmax) ||
      !Number.isFinite(rawXmax)
    ) {
      return null;
    }

    const padX = 28; // generous horizontal margin so column-edge figures never clip
    const padY = 18;
    const ymin = Math.max(0, Math.min(rawYmin, rawYmax) - padY);
    const ymax = Math.min(1000, Math.max(rawYmin, rawYmax) + padY);
    const xmin = Math.max(0, Math.min(rawXmin, rawXmax) - padX);
    const xmax = Math.min(1000, Math.max(rawXmin, rawXmax) + padX);

    if (ymax - ymin < 10 || xmax - xmin < 10) return null;

    const pageCanvas = await getCachedPageCanvas(pageNumber);
    const sx = Math.floor((xmin / 1000) * pageCanvas.width);
    const sy = Math.floor((ymin / 1000) * pageCanvas.height);
    const sw = Math.max(16, Math.ceil(((xmax - xmin) / 1000) * pageCanvas.width));
    const sh = Math.max(16, Math.ceil(((ymax - ymin) / 1000) * pageCanvas.height));

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = sw;
    cropCanvas.height = sh;
    const ctx = cropCanvas.getContext("2d");
    if (!ctx) return null;

    ctx.drawImage(pageCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return canvasToCompressedDataUrl(cropCanvas);
  }

  return {
    numPages: pdfDoc.numPages,
    renderPage,
    cropNormalizedBox,
  };
}

export async function compressImageBlobToDataUrl(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Canvas context unavailable");
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvasToCompressedDataUrl(canvas);
}
