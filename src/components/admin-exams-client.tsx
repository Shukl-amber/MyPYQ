"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Clock,
  Edit3,
  Lock,
  Plus,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import type { ExamSectionConfig, QuestionType } from "@/db/schema";

export interface ExamProfileRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  totalDurationMinutes: number;
  sections: ExamSectionConfig[];
  marksPerCorrect: number;
  negativeMarking: number;
  allowedQuestionTypes: QuestionType[];
  paperCount: number;
}

interface FormState {
  id: string | null;
  name: string;
  description: string;
  totalDurationMinutes: number;
  marksPerCorrect: number;
  negativeMarking: number;
  allowedQuestionTypes: QuestionType[];
  sections: ExamSectionConfig[];
}

const EMPTY_FORM: FormState = {
  id: null,
  name: "",
  description: "",
  totalDurationMinutes: 120,
  marksPerCorrect: 1,
  negativeMarking: 0.33,
  allowedQuestionTypes: ["MCQ"],
  sections: [
    {
      name: "Section A",
      questionCount: 30,
      timeLimitMinutes: null,
      lockedInOrder: false,
      marksPerCorrect: null,
      negativeMarking: null,
    },
  ],
};

export function AdminExamsClient({
  initialExams,
}: {
  initialExams: ExamProfileRow[];
}) {
  const [examList, setExamList] = useState<ExamProfileRow[]>(initialExams);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/exams");
    if (res.ok) {
      const data = await res.json();
      setExamList(data.exams);
    }
  }

  function openCreate() {
    setError(null);
    setForm({ ...EMPTY_FORM, sections: [...EMPTY_FORM.sections] });
  }

  function openEdit(exam: ExamProfileRow) {
    setError(null);
    setForm({
      id: exam.id,
      name: exam.name,
      description: exam.description ?? "",
      totalDurationMinutes: exam.totalDurationMinutes,
      marksPerCorrect: exam.marksPerCorrect,
      negativeMarking: exam.negativeMarking,
      allowedQuestionTypes: [...exam.allowedQuestionTypes],
      sections: exam.sections.map((s) => ({ ...s })),
    });
  }

  function toggleQuestionType(qType: QuestionType) {
    if (!form) return;
    const exists = form.allowedQuestionTypes.includes(qType);
    const next = exists
      ? form.allowedQuestionTypes.filter((t) => t !== qType)
      : [...form.allowedQuestionTypes, qType];
    if (next.length === 0) return;
    setForm({ ...form, allowedQuestionTypes: next });
  }

  function updateSection(idx: number, patch: Partial<ExamSectionConfig>) {
    if (!form) return;
    const next = form.sections.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    setForm({ ...form, sections: next });
  }

  function addSection() {
    if (!form) return;
    setForm({
      ...form,
      sections: [
        ...form.sections,
        {
          name: `Section ${form.sections.length + 1}`,
          questionCount: 20,
          timeLimitMinutes: null,
          lockedInOrder: false,
          marksPerCorrect: null,
          negativeMarking: null,
        },
      ],
    });
  }

  function removeSection(idx: number) {
    if (!form || form.sections.length <= 1) return;
    setForm({
      ...form,
      sections: form.sections.filter((_, i) => i !== idx),
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setError(null);
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        description: form.description.trim() || null,
        totalDurationMinutes: Number(form.totalDurationMinutes),
        marksPerCorrect: Number(form.marksPerCorrect),
        negativeMarking: Number(form.negativeMarking),
        allowedQuestionTypes: form.allowedQuestionTypes,
        sections: form.sections.map((s) => ({
          name: s.name,
          questionCount: Number(s.questionCount),
          timeLimitMinutes:
            s.timeLimitMinutes && Number(s.timeLimitMinutes) > 0
              ? Number(s.timeLimitMinutes)
              : null,
          lockedInOrder: Boolean(s.lockedInOrder),
          marksPerCorrect:
            s.marksPerCorrect !== null &&
            s.marksPerCorrect !== undefined &&
            String(s.marksPerCorrect) !== ""
              ? Number(s.marksPerCorrect)
              : null,
          negativeMarking:
            s.negativeMarking !== null &&
            s.negativeMarking !== undefined &&
            String(s.negativeMarking) !== ""
              ? Number(s.negativeMarking)
              : null,
        })),
      };

      const url = form.id ? `/api/exams/${form.id}` : "/api/exams";
      const method = form.id ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save exam profile.");
      } else {
        setForm(null);
        await refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(exam: ExamProfileRow) {
    if (
      !window.confirm(
        `Delete "${exam.name}"? This also deletes its ${exam.paperCount} linked paper(s).`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/exams/${exam.id}`, { method: "DELETE" });
    if (res.ok) {
      setExamList((prev) => prev.filter((e) => e.id !== exam.id));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3.5 text-sm text-amber-900">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            GATE, CAT, CDS, and AFCAT are pre-seeded as starter templates.
            Verify section counts, timers, and negative marking against the
            official exam notices before publishing mocks.
          </span>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Add New Exam
        </button>
      </div>

      {form && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">
              {form.id ? `Edit Exam: ${form.name}` : "Create New Exam Profile"}
            </h2>
            <button
              type="button"
              onClick={() => setForm(null)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">
                Exam Name
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. GATE CS, UPSC NDA, JEE Main"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Total Duration (mins)
              </label>
              <input
                type="number"
                min={1}
                max={720}
                required
                value={form.totalDurationMinutes}
                onChange={(e) =>
                  setForm({
                    ...form,
                    totalDurationMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  + Marks
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={form.marksPerCorrect}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      marksPerCorrect: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  - Negative
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={form.negativeMarking}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      negativeMarking: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700">
                Description / Notice Notes
              </label>
              <input
                type="text"
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="Notes about official marking scheme or paper pattern"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Allowed Question Types
              </label>
              <div className="mt-2 flex gap-3">
                {(["MCQ", "MSQ", "NAT"] as QuestionType[]).map((qt) => (
                  <label
                    key={qt}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={form.allowedQuestionTypes.includes(qt)}
                      onChange={() => toggleQuestionType(qt)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    {qt}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Sections ({form.sections.length})
              </h3>
              <button
                type="button"
                onClick={addSection}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Section
              </button>
            </div>

            <div className="space-y-2.5">
              {form.sections.map((sec, idx) => (
                <div
                  key={idx}
                  className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12 items-end"
                >
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Section Name
                    </label>
                    <input
                      type="text"
                      required
                      value={sec.name}
                      onChange={(e) =>
                        updateSection(idx, { name: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Questions
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={sec.questionCount}
                      onChange={(e) =>
                        updateSection(idx, {
                          questionCount: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Time Limit (mins)
                    </label>
                    <input
                      type="number"
                      min={1}
                      placeholder="None"
                      value={sec.timeLimitMinutes ?? ""}
                      onChange={(e) =>
                        updateSection(idx, {
                          timeLimitMinutes: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Override (+ / -)
                    </label>
                    <div className="mt-1 flex gap-1">
                      <input
                        type="number"
                        step="0.01"
                        placeholder="+"
                        value={sec.marksPerCorrect ?? ""}
                        onChange={(e) =>
                          updateSection(idx, {
                            marksPerCorrect: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="-"
                        value={sec.negativeMarking ?? ""}
                        onChange={(e) =>
                          updateSection(idx, {
                            negativeMarking: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2 flex items-center pb-1.5">
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sec.lockedInOrder}
                        onChange={(e) =>
                          updateSection(idx, {
                            lockedInOrder: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Locked in order
                    </label>
                  </div>
                  <div className="sm:col-span-1 flex justify-end pb-1">
                    <button
                      type="button"
                      disabled={form.sections.length <= 1}
                      onClick={() => removeSection(idx)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setForm(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving..." : "Save Exam Profile"}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {examList.map((exam) => (
          <div
            key={exam.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {exam.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium">
                      <Clock className="h-3 w-3" />
                      {exam.totalDurationMinutes} mins
                    </span>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
                      +{exam.marksPerCorrect} / -{exam.negativeMarking}
                    </span>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-medium text-indigo-700">
                      {exam.allowedQuestionTypes.join(", ")}
                    </span>
                    <span className="text-slate-400">
                      {exam.paperCount} paper{exam.paperCount === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(exam)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(exam)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    title="Delete exam"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {exam.description && (
                <p className="mt-2.5 text-xs text-slate-500">
                  {exam.description}
                </p>
              )}

              <div className="mt-4 space-y-1.5">
                {exam.sections.map((sec, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                  >
                    <div className="flex items-center gap-2 font-medium">
                      {sec.lockedInOrder ? (
                        <Lock className="h-3.5 w-3.5 text-amber-600" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      <span>{sec.name}</span>
                    </div>
                    <div className="flex items-center gap-3 text-slate-500">
                      <span>{sec.questionCount} Qs</span>
                      <span>
                        {sec.timeLimitMinutes
                          ? `${sec.timeLimitMinutes}m`
                          : "No limit"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
