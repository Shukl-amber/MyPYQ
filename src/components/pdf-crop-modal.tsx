"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Crop, X } from "lucide-react";
import type { LoadedPdfHelper } from "@/lib/pdf-client-cropper";

export function PdfCropModal({
  pdfHelper,
  initialPage,
  questionNumber,
  onApplyCrop,
  onClose,
}: {
  pdfHelper: LoadedPdfHelper;
  initialPage: number;
  questionNumber: number;
  onApplyCrop: (dataUrl: string, pageUsed: number) => void;
  onClose: () => void;
}) {
  const [page, setPage] = useState(
    Math.max(1, Math.min(pdfHelper.numPages, initialPage))
  );
  const [rendering, setRendering] = useState(true);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(
    null
  );
  const [dragEnd, setDragEnd] = useState<{ x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function draw() {
      if (!canvasRef.current) return;
      setRendering(true);
      await pdfHelper.renderPage(page, canvasRef.current, 1.8);
      if (!cancelled) {
        setRendering(false);
        setDragStart(null);
        setDragEnd(null);
      }
    }
    void draw();
    return () => {
      cancelled = true;
    };
  }, [pdfHelper, page]);

  function getRelativePoint(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  }

  const selectionRect =
    dragStart && dragEnd
      ? {
          left: Math.min(dragStart.x, dragEnd.x),
          top: Math.min(dragStart.y, dragEnd.y),
          width: Math.abs(dragEnd.x - dragStart.x),
          height: Math.abs(dragEnd.y - dragStart.y),
        }
      : null;

  async function handleConfirmCrop() {
    if (!selectionRect || selectionRect.width < 0.01 || selectionRect.height < 0.01) {
      return;
    }
    const box: [number, number, number, number] = [
      Math.round(selectionRect.top * 1000),
      Math.round(selectionRect.left * 1000),
      Math.round((selectionRect.top + selectionRect.height) * 1000),
      Math.round((selectionRect.left + selectionRect.width) * 1000),
    ];
    const dataUrl = await pdfHelper.cropNormalizedBox(page, box);
    if (dataUrl) {
      onApplyCrop(dataUrl, page);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Crop Diagram for Q{questionNumber}
            </h3>
            <p className="text-xs text-slate-500">
              Click and drag across the diagram (and visual options if needed).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-semibold text-slate-700">
              Page {page} / {pdfHelper.numPages}
            </span>
            <button
              type="button"
              disabled={page >= pdfHelper.numPages}
              onClick={() => setPage((p) => Math.min(pdfHelper.numPages, p + 1))}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="ml-2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-200 p-4 flex justify-center">
          <div className="relative inline-block select-none shadow-md">
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                const pt = getRelativePoint(e);
                setDragStart(pt);
                setDragEnd(pt);
              }}
              onMouseMove={(e) => {
                if (!dragStart) return;
                if (e.buttons !== 1) return;
                setDragEnd(getRelativePoint(e));
              }}
              onMouseUp={(e) => {
                if (!dragStart) return;
                setDragEnd(getRelativePoint(e));
              }}
              className="max-w-full h-auto block cursor-crosshair bg-white"
            />
            {rendering && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-medium text-slate-700">
                Rendering page...
              </div>
            )}
            {selectionRect && (
              <div
                className="pointer-events-none absolute border-2 border-indigo-600 bg-indigo-500/15"
                style={{
                  left: `${selectionRect.left * 100}%`,
                  top: `${selectionRect.top * 100}%`,
                  width: `${selectionRect.width * 100}%`,
                  height: `${selectionRect.height * 100}%`,
                }}
              />
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-xs text-slate-500">
            {selectionRect
              ? "Selection ready — click Use Crop to attach."
              : "Drag a box on the PDF page above."}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                !selectionRect ||
                selectionRect.width < 0.01 ||
                selectionRect.height < 0.01
              }
              onClick={handleConfirmCrop}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
            >
              <Crop className="h-3.5 w-3.5" />
              Use Crop
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
