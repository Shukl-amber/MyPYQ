"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode,
  FileJson,
  Loader2,
  MinusCircle,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { QuestionOption, StoredAnswer, StoredUserResponse } from "@/db/schema";
import { MathMarkdown } from "@/components/math-markdown";
import { KeyHotswapBar } from "@/components/key-hotswap-bar";
import { formatDuration, formatStoredAnswer } from "@/lib/scoring";
import {
  buildMissedHtmlExport,
  buildMissedJsonExport,
  triggerFileDownload,
  type AttemptExportMeta,
} from "@/lib/attempt-export";

export interface ScoreQuestionItem {
  id: string;
  questionNumber: number;
  section: string;
  topic: string;
  subtopic: string | null;
  passageText?: string | null;
  text: string;
  imageUrl: string | null;
  options: QuestionOption[];
  correctAnswer: StoredAnswer;
  selectedOption: StoredUserResponse | null;
  isCorrect: boolean | null;
  marksAwarded: number;
  secondsSpent: number;
  expectedSeconds: number;
  shortExplanation: string | null;
  detailedExplanation: string | null;
}

export function ScoreReviewClient({
  meta,
  items: initialItems,
}: {
  meta: AttemptExportMeta;
  items: ScoreQuestionItem[];
}) {
  const [items, setItems] = useState<ScoreQuestionItem[]>(initialItems);
  const [filterMode, setFilterMode] = useState<"all" | "missed">("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [explaining, setExplaining] = useState(false);
  const [explainStatus, setExplainStatus] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const missedItems = useMemo(
    () => items.filter((i) => i.isCorrect !== true),
    [items]
  );

  const displayedItems = useMemo(
    () => (filterMode === "missed" ? missedItems : items),
    [filterMode, missedItems, items]
  );

  const missingExplanationsCount = useMemo(
    () => missedItems.filter((i) => !i.detailedExplanation).length,
    [missedItems]
  );

  function toggle(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function safeFilename(ext: string) {
    const base = meta.paperTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return `${base || "attempt"}-wrong-unanswered.${ext}`;
  }

  async function runGenerateMissedExplanations(): Promise<
    ScoreQuestionItem[] | null
  > {
    setExplainStatus(null);
    setExplaining(true);
    try {
      const res = await fetch(`/api/attempts/${meta.attemptId}/explain-missed`, {
        method: "POST",
      });
      const data = await res.json();

      if (data.explanations) {
        const updated = items.map((item) => {
          const exp = data.explanations[item.id];
          if (!exp) return item;
          return {
            ...item,
            shortExplanation: exp.shortExplanation ?? item.shortExplanation,
            detailedExplanation:
              exp.detailedExplanation ?? item.detailedExplanation,
          };
        });
        setItems(updated);

        // Expand missed items & switch to Wrong & Unanswered view so user sees steps immediately
        const expandMissed: Record<string, boolean> = { ...expanded };
        for (const m of missedItems) {
          expandMissed[m.id] = true;
        }
        setExpanded(expandMissed);
        setFilterMode("missed");

        if (!res.ok) {
          setExplainStatus({
            type: "err",
            text: data.error ?? "Partial failure generating explanations.",
          });
          return updated;
        }

        setExplainStatus({
          type: "ok",
          text: `Ready for all ${data.totalMissed} wrong/unanswered questions (${data.newlyGenerated} generated via ${data.keyUsed}, ${data.fromCache} cached).`,
        });
        return updated;
      }

      setExplainStatus({
        type: "err",
        text: data.error ?? "Failed to generate explanations.",
      });
      return null;
    } finally {
      setExplaining(false);
    }
  }

  async function handleOneClickExplainAndExport(format: "html" | "json") {
    let latestItems = items;
    if (missingExplanationsCount > 0) {
      const result = await runGenerateMissedExplanations();
      if (!result) return;
      latestItems = result;
    }

    if (format === "html") {
      const html = buildMissedHtmlExport(meta, latestItems);
      triggerFileDownload(safeFilename("html"), html, "text/html;charset=utf-8");
    } else {
      const json = buildMissedJsonExport(meta, latestItems);
      triggerFileDownload(
        safeFilename("json"),
        json,
        "application/json;charset=utf-8"
      );
    }
  }

  return (
    <div className="space-y-4">
      {/* Wrong & Unanswered Analysis + Export Controls */}
      <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Wrong &amp; Unanswered Analysis ({missedItems.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Generate full formulas and step-by-step solutions for only the
              questions you missed or skipped, and export as self-contained HTML
              or JSON.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={explaining || missedItems.length === 0}
              onClick={() => void runGenerateMissedExplanations()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {explaining ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Generating Formulas &amp; Steps...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {missingExplanationsCount > 0
                      ? `Explain Missed (${missingExplanationsCount})`
                      : "Show Missed Solutions"}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={explaining || missedItems.length === 0}
              onClick={() => void handleOneClickExplainAndExport("html")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
              title="Generates formulas & steps for missed questions (if not cached) and downloads HTML"
            >
              <FileCode className="h-3.5 w-3.5" />
              <span>1-Click Explain &amp; Export HTML</span>
            </button>

            <button
              type="button"
              disabled={missedItems.length === 0}
              onClick={() => {
                const html = buildMissedHtmlExport(meta, items);
                triggerFileDownload(
                  safeFilename("html"),
                  html,
                  "text/html;charset=utf-8"
                );
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>HTML</span>
            </button>

            <button
              type="button"
              disabled={missedItems.length === 0}
              onClick={() => {
                const json = buildMissedJsonExport(meta, items);
                triggerFileDownload(
                  safeFilename("json"),
                  json,
                  "application/json;charset=utf-8"
                );
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <FileJson className="h-3.5 w-3.5" />
              <span>JSON</span>
            </button>
          </div>
        </div>

        <KeyHotswapBar />

        {explainStatus && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              explainStatus.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {explainStatus.type === "ok" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{explainStatus.text}</span>
          </div>
        )}
      </div>

      {/* Question Review List */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Question-by-Question Review ({displayedItems.length})
            </h2>
            <p className="text-xs text-slate-500">
              Click any question row to expand stem, diagram, options, and
              step-by-step formulas.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                filterMode === "all"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("missed")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                filterMode === "missed"
                  ? "bg-rose-600 text-white"
                  : "bg-rose-50 text-rose-700 hover:bg-rose-100"
              }`}
            >
              Wrong &amp; Unanswered ({missedItems.length})
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {displayedItems.map((item) => {
            const isOpen = Boolean(expanded[item.id]);
            const correctText = formatStoredAnswer(item.correctAnswer);
            const selectedText = formatStoredAnswer(item.selectedOption);

            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-left hover:bg-slate-50/80 cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-7 w-9 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-800">
                      Q{item.questionNumber}
                    </span>
                    {item.isCorrect === true ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : item.isCorrect === false ? (
                      <XCircle className="h-4 w-4 text-rose-600" />
                    ) : (
                      <MinusCircle className="h-4 w-4 text-slate-400" />
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-800">
                        <span>
                          {item.section} ·{" "}
                          <span className="text-indigo-700">{item.topic}</span>
                        </span>
                        {item.detailedExplanation && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Steps Ready
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        Your answer: <strong>{selectedText}</strong> · Correct:{" "}
                        <strong className="text-emerald-700">
                          {correctText}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs">
                    <span className="text-slate-500">
                      {formatDuration(item.secondsSpent)}
                    </span>
                    <span
                      className={`font-bold ${
                        item.marksAwarded > 0
                          ? "text-emerald-700"
                          : item.marksAwarded < 0
                            ? "text-rose-700"
                            : "text-slate-500"
                      }`}
                    >
                      {item.marksAwarded > 0
                        ? `+${item.marksAwarded}`
                        : item.marksAwarded}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-slate-100 bg-slate-50/60 px-6 py-4 space-y-3">
                    <div className="text-sm text-slate-900 space-y-2">
                      {item.passageText && (
                        <div className="rounded-xl border-l-4 border-indigo-400 bg-indigo-50/50 p-3 text-xs text-slate-800">
                          <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                            Passage / Directions
                          </div>
                          <MathMarkdown
                            content={item.passageText}
                            className="text-xs"
                          />
                        </div>
                      )}
                      <MathMarkdown content={item.text} />
                      {item.imageUrl && (
                        <div className="rounded-xl border border-slate-200 bg-white p-2 inline-block max-w-full">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={item.imageUrl}
                            alt={`Diagram for Question ${item.questionNumber}`}
                            className="max-h-80 w-auto max-w-full object-contain rounded-lg"
                          />
                        </div>
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {item.options.map((opt) => {
                        const isCorrectOpt =
                          item.correctAnswer.type === "MCQ" &&
                          item.correctAnswer.value.toUpperCase() ===
                            opt.key.toUpperCase();
                        const isUserOpt =
                          item.selectedOption?.type === "MCQ" &&
                          item.selectedOption.value.toUpperCase() ===
                            opt.key.toUpperCase();

                        let border = "border-slate-200 bg-white";
                        if (isCorrectOpt) {
                          border = "border-emerald-400 bg-emerald-50";
                        } else if (isUserOpt && !isCorrectOpt) {
                          border = "border-rose-300 bg-rose-50";
                        }

                        return (
                          <div
                            key={opt.key}
                            className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${border}`}
                          >
                            <span className="font-bold text-slate-700">
                              {opt.key}.
                            </span>
                            <div className="flex-1 text-slate-800">
                              <MathMarkdown content={opt.text} />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {item.detailedExplanation && (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-700">
                          Formulas &amp; Step-by-Step Solution
                        </div>
                        <MathMarkdown
                          content={item.detailedExplanation}
                          className="text-xs sm:text-sm"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
