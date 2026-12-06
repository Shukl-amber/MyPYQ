"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Layers,
  Lock,
  Search,
  Shuffle,
  Trash2,
  Edit3,
  X,
} from "lucide-react";
import type { QuestionOption, StoredAnswer } from "@/db/schema";
import { MathMarkdown } from "@/components/math-markdown";
import { formatStoredAnswer } from "@/lib/scoring";

interface BankQuestionItem {
  id: string;
  examId: string;
  examName: string;
  groupId: string | null;
  orderInGroup: number | null;
  passageText: string | null;
  section: string;
  topic: string;
  subtopic: string | null;
  text: string;
  imageUrl: string | null;
  hasDiagram: boolean;
  options: QuestionOption[];
  correctAnswer: StoredAnswer;
  marks: number;
  negativeMarks: number | null;
  expectedSeconds: number;
  source: "real" | "generated";
  attemptedByMe: boolean;
}

interface BankPayload {
  isAdmin: boolean;
  stats: {
    totalDeduplicated: number;
    unseenCount: number;
    realCount: number;
    generatedCount: number;
    diagramCount: number;
    groupCount: number;
  };
  facets: {
    sections: Array<{ section: string; total: number; unseen: number }>;
    topics: Array<{
      section: string;
      topic: string;
      total: number;
      unseen: number;
    }>;
  };
  questions: BankQuestionItem[];
}

export function BankClient({
  exams,
  initialData,
}: {
  exams: Array<{ id: string; name: string }>;
  initialData: BankPayload;
}) {
  const [data, setData] = useState<BankPayload>(initialData);
  const [examId, setExamId] = useState("");
  const [section, setSection] = useState("");
  const [topic, setTopic] = useState("");
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  const [editing, setEditing] = useState<BankQuestionItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const fetchBank = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (examId) qs.set("examId", examId);
      if (section) qs.set("section", section);
      if (topic) qs.set("topic", topic);
      if (source) qs.set("source", source);
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`/api/bank?${qs.toString()}`);
      if (res.ok) {
        const next = (await res.json()) as BankPayload;
        setData(next);
      }
    } finally {
      setLoading(false);
    }
  }, [examId, section, topic, source, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchBank();
    }, 180);
    return () => clearTimeout(t);
  }, [fetchBank]);

  async function handleDelete(id: string) {
    if (!window.confirm("Remove this canonical question from the Question Bank?")) {
      return;
    }
    const res = await fetch(`/api/bank/${id}`, { method: "DELETE" });
    if (res.ok) {
      await fetchBank();
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/bank/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section: editing.section,
          topic: editing.topic,
          subtopic: editing.subtopic,
          text: editing.text,
          passageText: editing.passageText,
          options: editing.options,
          correctAnswer: editing.correctAnswer,
          marks: Number(editing.marks),
          negativeMarks: editing.negativeMarks,
          expectedSeconds: Number(editing.expectedSeconds),
        }),
      });
      if (res.ok) {
        setEditing(null);
        await fetchBank();
      }
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Stats Bar */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Deduplicated Total
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {data.stats.totalDeduplicated}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Unseen For You
          </div>
          <div className="mt-1 text-2xl font-bold text-indigo-700">
            {data.stats.unseenCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Real / Generated
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {data.stats.realCount}{" "}
            <span className="text-sm font-medium text-slate-400">
              / {data.stats.generatedCount}
            </span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Passage Groups
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {data.stats.groupCount}
          </div>
        </div>
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-indigo-800">
              Zero-AI Builder
            </div>
            <div className="text-[11px] text-indigo-700">
              Mix unseen bank Qs
            </div>
          </div>
          <Link
            href="/papers/assemble"
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Assemble
          </Link>
        </div>
      </div>

      {!data.isAdmin && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            To keep unseen PYQs unspoiled for blind mocks, you can browse
            questions you&apos;ve already attempted below. Use{" "}
            <Link href="/papers/assemble" className="font-bold underline">
              Assemble Mock
            </Link>{" "}
            to generate a timed practice paper from your{" "}
            <strong>{data.stats.unseenCount}</strong> unseen questions.
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search stem, passage, or topic..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
          />
        </div>

        <select
          value={examId}
          onChange={(e) => {
            setExamId(e.target.value);
            setSection("");
            setTopic("");
          }}
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All Exams</option>
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}
            </option>
          ))}
        </select>

        <select
          value={section}
          onChange={(e) => setSection(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All Sections</option>
          {data.facets.sections.map((s) => (
            <option key={s.section} value={s.section}>
              {s.section} ({s.total})
            </option>
          ))}
        </select>

        <select
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All Topics</option>
          {data.facets.topics.map((t) => (
            <option key={`${t.section}-${t.topic}`} value={t.topic}>
              {t.topic} ({t.total})
            </option>
          ))}
        </select>

        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All Sources</option>
          <option value="real">Real PYQ</option>
          <option value="generated">Generated</option>
        </select>
      </div>

      {/* Topic Availability Pills */}
      {data.facets.topics.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            <Layers className="h-3.5 w-3.5" />
            <span>Top Topics (Total · Unseen)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {data.facets.topics.slice(0, 20).map((t) => (
              <button
                key={`${t.section}-${t.topic}`}
                type="button"
                onClick={() =>
                  setTopic((prev) => (prev === t.topic ? "" : t.topic))
                }
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  topic === t.topic
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {t.topic} · {t.total} ({t.unseen} new)
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Question List */}
      <div className="space-y-3">
        {loading && (
          <div className="text-xs text-slate-500">Refreshing Question Bank...</div>
        )}

        {data.questions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            <BookOpen className="mx-auto h-6 w-6 text-slate-400 mb-2" />
            {data.isAdmin
              ? "No questions in the bank match those filters yet."
              : "You haven't attempted any matching questions yet. Start a mock from Papers or Assemble Mock!"}
          </div>
        ) : (
          data.questions.map((q) => (
            <div
              key={q.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700">
                    {q.examName}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                    {q.section}
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
                    {q.topic}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] uppercase text-slate-600">
                    {q.source}
                  </span>
                  {q.groupId && (
                    <span className="rounded-full bg-violet-50 px-2.5 py-0.5 font-medium text-violet-700">
                      Grouped #{q.orderInGroup ?? 1}
                    </span>
                  )}
                </div>

                {data.isAdmin && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditing(q)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(q.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {q.passageText && (
                <div className="rounded-xl border-l-4 border-indigo-400 bg-indigo-50/50 p-3 text-xs text-slate-800">
                  <div className="font-bold text-indigo-800 mb-1 uppercase tracking-wide text-[10px]">
                    Shared Passage
                  </div>
                  <MathMarkdown content={q.passageText} className="text-xs" />
                </div>
              )}

              <div className="text-sm text-slate-900">
                <MathMarkdown content={q.text} />
              </div>

              {q.imageUrl && (
                <div className="rounded-xl border border-slate-200 bg-white p-2 inline-block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={q.imageUrl}
                    alt="Question diagram"
                    className="max-h-60 w-auto rounded-lg object-contain"
                  />
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                {q.options.map((o) => {
                  const isAns =
                    q.correctAnswer.type === "MCQ" &&
                    q.correctAnswer.value === o.key;
                  return (
                    <div
                      key={o.key}
                      className={`flex items-start gap-2 rounded-xl border p-2 text-xs ${
                        isAns
                          ? "border-emerald-400 bg-emerald-50"
                          : "border-slate-200 bg-slate-50/50"
                      }`}
                    >
                      <span className="font-bold text-slate-700">{o.key}.</span>
                      <div className="flex-1">
                        <MathMarkdown content={o.text} />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="text-xs text-slate-500">
                Answer:{" "}
                <strong className="text-emerald-700">
                  {formatStoredAnswer(q.correctAnswer)}
                </strong>{" "}
                · +{q.marks} / -{q.negativeMarks ?? 0} · Expected{" "}
                {q.expectedSeconds}s
              </div>
            </div>
          ))
        )}
      </div>

      {/* Admin Edit Bank Question Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Edit Canonical Bank Question
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Section
                </label>
                <input
                  type="text"
                  value={editing.section}
                  onChange={(e) =>
                    setEditing({ ...editing, section: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Topic
                </label>
                <input
                  type="text"
                  value={editing.topic}
                  onChange={(e) =>
                    setEditing({ ...editing, topic: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Expected Seconds
                </label>
                <input
                  type="number"
                  value={editing.expectedSeconds}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      expectedSeconds: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            {editing.passageText !== null && (
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Shared Group Passage
                </label>
                <textarea
                  rows={4}
                  value={editing.passageText}
                  onChange={(e) =>
                    setEditing({ ...editing, passageText: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs font-mono"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Question Stem
              </label>
              <textarea
                rows={4}
                value={editing.text}
                onChange={(e) =>
                  setEditing({ ...editing, text: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-xs font-mono"
              />
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {editing.options.map((opt, idx) => (
                <div key={opt.key} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="bank-edit-ans"
                    checked={
                      editing.correctAnswer.type === "MCQ" &&
                      editing.correctAnswer.value === opt.key
                    }
                    onChange={() =>
                      setEditing({
                        ...editing,
                        correctAnswer: { type: "MCQ", value: opt.key },
                      })
                    }
                  />
                  <span className="text-xs font-bold">{opt.key}.</span>
                  <input
                    type="text"
                    value={opt.text}
                    onChange={(e) => {
                      const next = editing.options.map((o, i) =>
                        i === idx ? { ...o, text: e.target.value } : o
                      );
                      setEditing({ ...editing, options: next });
                    }}
                    className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                {savingEdit ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
