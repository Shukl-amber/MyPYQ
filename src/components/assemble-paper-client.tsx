"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play, Save, Shuffle, Sparkles } from "lucide-react";
import type { ExamSectionConfig } from "@/db/schema";

interface ExamOption {
  id: string;
  name: string;
  totalDurationMinutes: number;
  sections: ExamSectionConfig[];
}

interface FacetsState {
  stats: {
    totalDeduplicated: number;
    unseenCount: number;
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
}

export function AssemblePaperClient({ exams }: { exams: ExamOption[] }) {
  const router = useRouter();
  const [examId, setExamId] = useState(exams[0]?.id ?? "");
  const [mode, setMode] = useState<"blueprint" | "custom">("blueprint");
  const [title, setTitle] = useState("");
  const [totalQuestions, setTotalQuestions] = useState<number>(() => {
    const first = exams[0];
    return first
      ? first.sections.reduce((acc, s) => acc + s.questionCount, 0)
      : 30;
  });
  const [durationMinutes, setDurationMinutes] = useState<number>(
    exams[0]?.totalDurationMinutes ?? 120
  );
  const [source, setSource] = useState<"both" | "real" | "generated">("both");
  const [difficulty, setDifficulty] = useState<
    "all" | "fast" | "medium" | "hard"
  >("all");
  const [selectedSections, setSelectedSections] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [includeDiagrams, setIncludeDiagrams] = useState(true);
  const [excludeAttempted, setExcludeAttempted] = useState(true);
  const [allowFallbackRepeats, setAllowFallbackRepeats] = useState(true);

  const [facetsData, setFacetsData] = useState<FacetsState | null>(null);
  const [loadedExamId, setLoadedExamId] = useState<string>("");
  const [submitting, setSubmitting] = useState<"start" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadingFacets = Boolean(examId) && loadedExamId !== examId;

  useEffect(() => {
    if (!examId) return;
    let cancelled = false;
    fetch(`/api/bank?examId=${encodeURIComponent(examId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setFacetsData(data);
          setLoadedExamId(examId);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadedExamId(examId);
      });
    return () => {
      cancelled = true;
    };
  }, [examId]);

  function handleExamChange(nextId: string) {
    setExamId(nextId);
    setSelectedSections([]);
    setSelectedTopics([]);
    const ex = exams.find((e) => e.id === nextId);
    if (ex) {
      setDurationMinutes(ex.totalDurationMinutes);
      setTotalQuestions(
        ex.sections.reduce((acc, s) => acc + s.questionCount, 0)
      );
    }
  }

  function toggleItem(list: string[], setList: (v: string[]) => void, val: string) {
    setList(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  }

  async function handleAssemble(andStart: boolean) {
    setError(null);
    setSubmitting(andStart ? "start" : "save");
    try {
      const res = await fetch("/api/papers/assemble", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examId,
          title: title.trim() || undefined,
          mode,
          totalQuestions: Number(totalQuestions),
          sections: selectedSections.length > 0 ? selectedSections : undefined,
          topics: selectedTopics.length > 0 ? selectedTopics : undefined,
          source,
          difficulty,
          includeDiagrams,
          excludeAttempted,
          allowFallbackRepeats,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to assemble paper.");
        return;
      }

      if (andStart) {
        const startRes = await fetch("/api/attempts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paperId: data.paper.id,
            durationMinutes: Number(durationMinutes) || 120,
          }),
        });
        const startData = await startRes.json();
        if (startRes.ok) {
          router.push(`/test/${startData.attempt.id}`);
          return;
        }
      }

      router.push("/papers");
      router.refresh();
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Exam Profile
          </label>
          <select
            value={examId}
            onChange={(e) => handleExamChange(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700">
            Paper Title (optional)
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Auto-generated if left blank"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Questions
            </label>
            <input
              type="number"
              min={1}
              max={300}
              value={totalQuestions}
              onChange={(e) => setTotalQuestions(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Duration (m)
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
        </div>
      </div>

      {/* Mode Switch */}
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setMode("blueprint")}
          className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
            mode === "blueprint"
              ? "border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600"
              : "border-slate-200 hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <span>Blueprint Mode (Exam-Accurate)</span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Matches the exam&apos;s section structure and real-PYQ topic
            weightage from the Question Bank.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setMode("custom")}
          className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
            mode === "custom"
              ? "border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600"
              : "border-slate-200 hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shuffle className="h-4 w-4 text-indigo-600" />
            <span>Custom Drill Mode</span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Focus freely on specific sections, topics, difficulty/time buckets,
            or source types.
          </p>
        </button>
      </div>

      {/* Bank Availability + Filters */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-800">
            Pool Availability:
          </span>
          {loadingFacets ? (
            <span className="text-slate-500">Checking Question Bank...</span>
          ) : facetsData ? (
            <span className="text-slate-700">
              <strong>{facetsData.stats.unseenCount}</strong> unseen ·{" "}
              <strong>{facetsData.stats.totalDeduplicated}</strong> total
              deduplicated questions in bank
            </span>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Question Source
            </label>
            <select
              value={source}
              onChange={(e) =>
                setSource(e.target.value as "both" | "real" | "generated")
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="both">Both (Real PYQs + Generated)</option>
              <option value="real">Real PYQs Only</option>
              <option value="generated">Generated Only</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Difficulty / Expected Time
            </label>
            <select
              value={difficulty}
              onChange={(e) =>
                setDifficulty(
                  e.target.value as "all" | "fast" | "medium" | "hard"
                )
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Levels</option>
              <option value="fast">Quick (&le; 60s expected)</option>
              <option value="medium">Moderate (61–120s expected)</option>
              <option value="hard">Deep / Hard (&gt; 120s expected)</option>
            </select>
          </div>
        </div>

        {facetsData && facetsData.facets.sections.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-700">
              Sections (leave empty for all)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {facetsData.facets.sections.map((s) => {
                const active = selectedSections.includes(s.section);
                return (
                  <button
                    key={s.section}
                    type="button"
                    onClick={() =>
                      toggleItem(
                        selectedSections,
                        setSelectedSections,
                        s.section
                      )
                    }
                    className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                      active
                        ? "bg-indigo-600 text-white"
                        : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {s.section} ({s.unseen}/{s.total} unseen)
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {facetsData && facetsData.facets.topics.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-700">
              Topics (leave empty for all)
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
              {facetsData.facets.topics
                .filter(
                  (t) =>
                    selectedSections.length === 0 ||
                    selectedSections.includes(t.section)
                )
                .map((t) => {
                  const active = selectedTopics.includes(t.topic);
                  return (
                    <button
                      key={`${t.section}-${t.topic}`}
                      type="button"
                      onClick={() =>
                        toggleItem(selectedTopics, setSelectedTopics, t.topic)
                      }
                      className={`rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        active
                          ? "bg-emerald-600 text-white"
                          : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {t.topic} ({t.unseen} new)
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={excludeAttempted}
              onChange={(e) => setExcludeAttempted(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>Exclude questions I&apos;ve already attempted</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={allowFallbackRepeats}
              onChange={(e) => setAllowFallbackRepeats(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>Allow repeats if unseen pool is smaller</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDiagrams}
              onChange={(e) => setIncludeDiagrams(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>Include diagram questions</span>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          disabled={submitting !== null}
          onClick={() => void handleAssemble(false)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
        >
          {submitting === "save" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          <span>Assemble &amp; Save to Papers</span>
        </button>

        <button
          type="button"
          disabled={submitting !== null}
          onClick={() => void handleAssemble(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
        >
          {submitting === "start" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          <span>Assemble &amp; Start Test</span>
        </button>
      </div>
    </div>
  );
}
