"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Clock,
  Edit3,
  Loader2,
  Play,
  Search,
  Trash2,
  X,
} from "lucide-react";

export interface PaperListItem {
  id: string;
  examId: string;
  examName: string;
  examDurationMinutes: number;
  marksPerCorrect: number;
  negativeMarking: number;
  title: string;
  year: number | null;
  source: "real" | "generated";
  status: "draft" | "published";
  totalQuestions: number;
  latestAttempt: {
    id: string;
    status: "in_progress" | "submitted" | "timed_out";
    score: number | null;
    maxScore: number | null;
  } | null;
}

export function PapersClient({
  papers,
  exams,
  isAdmin,
  initialExamFilter = "",
  initialStartPaperId = "",
}: {
  papers: PaperListItem[];
  exams: Array<{ id: string; name: string }>;
  isAdmin: boolean;
  initialExamFilter?: string;
  initialStartPaperId?: string;
}) {
  const router = useRouter();
  const [paperList, setPaperList] = useState(papers);
  const [examFilter, setExamFilter] = useState(initialExamFilter);
  const [query, setQuery] = useState("");
  const [launchPaper, setLaunchPaper] = useState<PaperListItem | null>(
    papers.find((p) => p.id === initialStartPaperId) ?? null
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    launchPaper?.examDurationMinutes ?? 120
  );
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return paperList.filter((p) => {
      if (examFilter && p.examId !== examFilter) return false;
      if (
        query.trim() &&
        !p.title.toLowerCase().includes(query.trim().toLowerCase()) &&
        !p.examName.toLowerCase().includes(query.trim().toLowerCase()) &&
        !(p.year && String(p.year).includes(query.trim()))
      ) {
        return false;
      }
      return true;
    });
  }, [paperList, examFilter, query]);

  function openLauncher(p: PaperListItem) {
    setError(null);
    setLaunchPaper(p);
    setDurationMinutes(p.examDurationMinutes);
  }

  async function handleStart(forceNew = false) {
    if (!launchPaper) return;
    setError(null);
    setStarting(true);
    try {
      const res = await fetch("/api/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperId: launchPaper.id,
          durationMinutes: Number(durationMinutes) || launchPaper.examDurationMinutes,
          forceNew,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to start test.");
        return;
      }
      router.push(`/test/${data.attempt.id}`);
    } finally {
      setStarting(false);
    }
  }

  async function handleDeletePaper(p: PaperListItem) {
    if (!window.confirm(`Delete "${p.title}"? This removes all its questions.`)) {
      return;
    }
    const res = await fetch(`/api/admin/papers/${p.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setPaperList((prev) => prev.filter((item) => item.id !== p.id));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by paper title, exam, or year..."
            className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          value={examFilter}
          onChange={(e) => setExamFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Exams</option>
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No matching papers found.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const hasInProgress = p.latestAttempt?.status === "in_progress";
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                        {p.examName}
                      </span>
                      {p.year && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                          {p.year}
                        </span>
                      )}
                      {p.status === "draft" && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                          Draft
                        </span>
                      )}
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-1">
                        <Link
                          href={`/admin/papers/${p.id}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Edit questions"
                        >
                          <Edit3 className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDeletePaper(p)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          title="Delete paper"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  <h3 className="mt-3 text-base font-bold text-slate-900">
                    {p.title}
                  </h3>

                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    <span>{p.totalQuestions} questions</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {p.examDurationMinutes} mins
                    </span>
                    <span>
                      +{p.marksPerCorrect} / -{p.negativeMarking}
                    </span>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  {p.latestAttempt && p.latestAttempt.status !== "in_progress" ? (
                    <Link
                      href={`/attempts/${p.latestAttempt.id}`}
                      className="text-xs font-medium text-slate-600 hover:text-indigo-600"
                    >
                      Last: {p.latestAttempt.score}/{p.latestAttempt.maxScore} →
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-400 capitalize">
                      {p.source} paper
                    </span>
                  )}

                  {hasInProgress && p.latestAttempt ? (
                    <Link
                      href={`/test/${p.latestAttempt.id}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Resume Test
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openLauncher(p)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Take Test
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {launchPaper && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                  {launchPaper.examName}
                </span>
                <h2 className="mt-2 text-lg font-bold text-slate-900">
                  {launchPaper.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLaunchPaper(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            <div className="rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
              <div>
                <strong>Questions:</strong> {launchPaper.totalQuestions}
              </div>
              <div>
                <strong>Default Marking:</strong> +{launchPaper.marksPerCorrect}{" "}
                correct, -{launchPaper.negativeMarking} wrong
              </div>
              <div>
                Answers and time spent per question autosave continuously.
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Test Duration (minutes) — defaults to real exam time
              </label>
              <input
                type="number"
                min={1}
                max={720}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLaunchPaper(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={starting}
                onClick={() => handleStart(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                {starting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Starting...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Start Exam
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
