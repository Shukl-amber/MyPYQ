"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import type { ExamSectionConfig, QuestionOption, QuestionType } from "@/db/schema";
import { MathMarkdown } from "@/components/math-markdown";

export interface EditableQuestion {
  id?: string;
  questionNumber: number;
  section: string;
  topic: string;
  subtopic: string | null;
  text: string;
  options: QuestionOption[];
  correctAnswer: { type: "MCQ"; value: string };
  marks: number;
  negativeMarks: number | null;
  expectedSeconds: number;
  type: QuestionType;
  uncertain: boolean;
  uncertaintyReason: string | null;
}

export interface ExamOption {
  id: string;
  name: string;
  marksPerCorrect: number;
  negativeMarking: number;
  sections: ExamSectionConfig[];
}

export function PaperEditor({
  mode,
  paperId,
  exams,
  initialExamId,
  initialTitle,
  initialYear,
  initialSource = "real",
  initialStatus = "published",
  initialQuestions,
  importMeta,
  onReset,
}: {
  mode: "create" | "edit";
  paperId?: string;
  exams: ExamOption[];
  initialExamId: string;
  initialTitle: string;
  initialYear: number | null;
  initialSource?: "real" | "generated";
  initialStatus?: "draft" | "published";
  initialQuestions: EditableQuestion[];
  importMeta?: {
    total: number;
    matchedAnswers: number;
    uncertainCount: number;
    cached: boolean;
  } | null;
  onReset?: () => void;
}) {
  const router = useRouter();
  const [examId, setExamId] = useState(initialExamId);
  const [title, setTitle] = useState(initialTitle);
  const [year, setYear] = useState<string>(
    initialYear ? String(initialYear) : ""
  );
  const [source, setSource] = useState<"real" | "generated">(initialSource);
  const [status, setStatus] = useState<"draft" | "published">(initialStatus);
  const [questions, setQuestions] =
    useState<EditableQuestion[]>(initialQuestions);
  const [onlyUncertain, setOnlyUncertain] = useState(false);
  const [previewMap, setPreviewMap] = useState<Record<number, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === examId) ?? exams[0],
    [exams, examId]
  );

  const uncertainCount = useMemo(
    () => questions.filter((q) => q.uncertain).length,
    [questions]
  );

  const displayedQuestions = useMemo(
    () =>
      questions
        .map((q, idx) => ({ q, idx }))
        .filter(({ q }) => (onlyUncertain ? q.uncertain : true)),
    [questions, onlyUncertain]
  );

  function updateQuestion(idx: number, patch: Partial<EditableQuestion>) {
    setQuestions((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  }

  function updateOption(qIdx: number, optIdx: number, text: string) {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = q.options.map((o, j) =>
          j === optIdx ? { ...o, text } : o
        );
        return { ...q, options: nextOpts };
      })
    );
  }

  function addBlankQuestion() {
    const nextNum =
      questions.reduce((m, q) => Math.max(m, q.questionNumber), 0) + 1;
    const defaultSection = selectedExam?.sections[0]?.name ?? "General";
    setQuestions((prev) => [
      ...prev,
      {
        questionNumber: nextNum,
        section: defaultSection,
        topic: "General",
        subtopic: null,
        text: "",
        options: [
          { key: "A", text: "" },
          { key: "B", text: "" },
          { key: "C", text: "" },
          { key: "D", text: "" },
        ],
        correctAnswer: { type: "MCQ", value: "A" },
        marks: selectedExam?.marksPerCorrect ?? 1,
        negativeMarks: selectedExam?.negativeMarking ?? 0,
        expectedSeconds: 90,
        type: "MCQ",
        uncertain: false,
        uncertaintyReason: null,
      },
    ]);
  }

  function removeQuestion(idx: number) {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSavePaper() {
    setError(null);
    if (!title.trim()) {
      setError("Paper title is required.");
      return;
    }
    if (questions.length === 0) {
      setError("Add at least one question before saving.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        examId,
        title: title.trim(),
        year: year.trim() ? Number(year) : null,
        source,
        status,
        questions: questions.map((q) => ({
          id: q.id,
          questionNumber: Number(q.questionNumber),
          section: q.section.trim() || "General",
          topic: q.topic.trim() || "General",
          subtopic: q.subtopic?.trim() || null,
          text: q.text,
          options: q.options,
          correctAnswer: q.correctAnswer,
          marks: Number(q.marks),
          negativeMarks:
            q.negativeMarks !== null && q.negativeMarks !== undefined
              ? Number(q.negativeMarks)
              : null,
          expectedSeconds: Number(q.expectedSeconds) || 90,
          type: q.type,
          uncertain: q.uncertain,
          uncertaintyReason: q.uncertaintyReason,
        })),
      };

      const url =
        mode === "edit" && paperId
          ? `/api/admin/papers/${paperId}`
          : "/api/admin/papers";
      const method = mode === "edit" ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save paper.");
      } else {
        router.push("/papers");
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {mode === "create"
                ? "Review & Edit Extracted Questions"
                : "Edit Paper & Questions"}
            </h2>
            {importMeta && (
              <p className="mt-0.5 text-xs text-slate-500">
                Extracted {importMeta.total} questions · Matched{" "}
                {importMeta.matchedAnswers} answers ·{" "}
                <span
                  className={
                    uncertainCount > 0
                      ? "font-semibold text-amber-700"
                      : "text-emerald-700"
                  }
                >
                  {uncertainCount} flagged for review
                </span>
                {importMeta.cached ? " · Served from AI cache" : ""}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onReset && (
              <button
                type="button"
                onClick={onReset}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Start Over
              </button>
            )}
            <button
              type="button"
              onClick={handleSavePaper}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? "Saving..." : "Save Paper to Bank"}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Exam Profile
            </label>
            <select
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700">
              Paper Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Year
            </label>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              placeholder="e.g. 2024"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Source
              </label>
              <select
                value={source}
                onChange={(e) =>
                  setSource(e.target.value as "real" | "generated")
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="real">Real PYQ</option>
                <option value="generated">Generated</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Status
              </label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "draft" | "published")
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyUncertain(false)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                !onlyUncertain
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              All Questions ({questions.length})
            </button>
            <button
              type="button"
              onClick={() => setOnlyUncertain(true)}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                onlyUncertain
                  ? "bg-amber-600 text-white"
                  : "bg-amber-50 text-amber-800 hover:bg-amber-100"
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Needs Review ({uncertainCount})
            </button>
          </div>

          <button
            type="button"
            onClick={addBlankQuestion}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Question
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {displayedQuestions.map(({ q, idx }) => {
          const showPreview = previewMap[idx] ?? true;
          const sectionNames = selectedExam?.sections.map((s) => s.name) ?? [];

          return (
            <div
              key={idx}
              className={`rounded-2xl border bg-white p-5 shadow-xs space-y-4 ${
                q.uncertain
                  ? "border-amber-400 ring-1 ring-amber-200"
                  : "border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-7 items-center rounded-lg bg-slate-900 px-2.5 text-xs font-bold text-white">
                    Q{q.questionNumber}
                  </span>
                  {q.uncertain ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {q.uncertaintyReason || "Flagged for review"}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Ready
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {q.uncertain && (
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(idx, {
                          uncertain: false,
                          uncertaintyReason: null,
                        })
                      }
                      className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    >
                      Mark Verified
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewMap((prev) => ({
                        ...prev,
                        [idx]: !showPreview,
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {showPreview ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" /> Hide KaTeX Preview
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" /> Show KaTeX Preview
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeQuestion(idx)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    title="Delete question"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Q. Number
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={q.questionNumber}
                    onChange={(e) =>
                      updateQuestion(idx, {
                        questionNumber: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Section
                  </label>
                  <select
                    value={
                      sectionNames.includes(q.section) ? q.section : "__custom"
                    }
                    onChange={(e) => {
                      if (e.target.value !== "__custom") {
                        updateQuestion(idx, { section: e.target.value });
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  >
                    {sectionNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    {!sectionNames.includes(q.section) && (
                      <option value="__custom">{q.section}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Topic
                  </label>
                  <input
                    type="text"
                    value={q.topic}
                    onChange={(e) =>
                      updateQuestion(idx, { topic: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Subtopic
                  </label>
                  <input
                    type="text"
                    value={q.subtopic ?? ""}
                    onChange={(e) =>
                      updateQuestion(idx, {
                        subtopic: e.target.value || null,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      + Marks
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={q.marks}
                      onChange={(e) =>
                        updateQuestion(idx, { marks: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      - Neg
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={q.negativeMarks ?? ""}
                      onChange={(e) =>
                        updateQuestion(idx, {
                          negativeMarks: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Expected Secs
                  </label>
                  <input
                    type="number"
                    min={5}
                    value={q.expectedSeconds}
                    onChange={(e) =>
                      updateQuestion(idx, {
                        expectedSeconds: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div
                className={`grid gap-4 ${
                  showPreview ? "lg:grid-cols-2" : "grid-cols-1"
                }`}
              >
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Question Text (Markdown + LaTeX $...$)
                  </label>
                  <textarea
                    rows={4}
                    value={q.text}
                    onChange={(e) =>
                      updateQuestion(idx, { text: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs leading-relaxed"
                  />
                </div>
                {showPreview && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      Rendered Preview
                    </div>
                    <MathMarkdown content={q.text} className="text-sm" />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-medium text-slate-600">
                  Options & Correct Answer
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {q.options.map((opt, optIdx) => {
                    const isCorrect = q.correctAnswer.value === opt.key;
                    return (
                      <div
                        key={opt.key}
                        className={`rounded-xl border p-2.5 ${
                          isCorrect
                            ? "border-emerald-400 bg-emerald-50/50"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-${idx}`}
                            checked={isCorrect}
                            onChange={() =>
                              updateQuestion(idx, {
                                correctAnswer: { type: "MCQ", value: opt.key },
                              })
                            }
                            className="h-4 w-4 text-emerald-600 cursor-pointer"
                            title={`Mark ${opt.key} as correct`}
                          />
                          <span className="text-xs font-bold text-slate-700 w-5">
                            {opt.key}.
                          </span>
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) =>
                              updateOption(idx, optIdx, e.target.value)
                            }
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-mono"
                          />
                        </div>
                        {showPreview && opt.text && (
                          <div className="mt-1.5 pl-7 text-xs text-slate-700">
                            <MathMarkdown content={opt.text} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
