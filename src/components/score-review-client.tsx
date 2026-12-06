"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, CheckCircle2, XCircle, MinusCircle } from "lucide-react";
import type { QuestionOption, StoredAnswer, StoredUserResponse } from "@/db/schema";
import { MathMarkdown } from "@/components/math-markdown";
import { formatDuration, formatStoredAnswer } from "@/lib/scoring";

export interface ScoreQuestionItem {
  id: string;
  questionNumber: number;
  section: string;
  topic: string;
  text: string;
  imageUrl: string | null;
  options: QuestionOption[];
  correctAnswer: StoredAnswer;
  selectedOption: StoredUserResponse | null;
  isCorrect: boolean | null;
  marksAwarded: number;
  secondsSpent: number;
}

export function ScoreReviewClient({ items }: { items: ScoreQuestionItem[] }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  function toggle(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      <div className="border-b border-slate-200 px-6 py-4">
        <h2 className="text-base font-bold text-slate-900">
          Question-by-Question Review ({items.length})
        </h2>
        <p className="text-xs text-slate-500">
          Click any question row to expand the full stem and options.
        </p>
      </div>

      <div className="divide-y divide-slate-100">
        {items.map((item) => {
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
                    <div className="text-xs font-semibold text-slate-800">
                      {item.section} ·{" "}
                      <span className="text-indigo-700">{item.topic}</span>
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
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
