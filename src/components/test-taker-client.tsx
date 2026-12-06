"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  Lock,
  Send,
  Wifi,
  WifiOff,
} from "lucide-react";
import type {
  ConfidenceLevel,
  ExamSectionConfig,
  QuestionOption,
  QuestionType,
  StoredUserResponse,
} from "@/db/schema";
import { MathMarkdown } from "@/components/math-markdown";
import { formatDuration, resolveQuestionMarking } from "@/lib/scoring";

export interface TestQuestion {
  id: string;
  questionNumber: number;
  section: string;
  topic: string;
  subtopic: string | null;
  passageText?: string | null;
  orderInGroup?: number | null;
  groupId?: string | null;
  text: string;
  imageUrl: string | null;
  hasDiagram: boolean;
  options: QuestionOption[];
  marks: number;
  negativeMarks: number | null;
  expectedSeconds: number;
  type: QuestionType;
}

export interface TestAnswerState {
  selectedOption: StoredUserResponse | null;
  secondsSpent: number;
  visits: number;
  markedForReview: boolean;
  guessedFlag: boolean;
  confidence: ConfidenceLevel | null;
}

interface PendingDelta {
  selectedOption?: StoredUserResponse | null;
  deltaSeconds: number;
  incrementVisits: number;
  markedForReview?: boolean;
  guessedFlag?: boolean;
  confidence?: ConfidenceLevel | null;
}

export function TestTakerClient({
  attemptId,
  paperTitle,
  examName,
  examSections,
  examMarksPerCorrect,
  examNegativeMarking,
  initialRemainingSeconds,
  initialActiveSectionIndex,
  initialSectionElapsed,
  questions,
  initialAnswers,
}: {
  attemptId: string;
  paperTitle: string;
  examName: string;
  examSections: ExamSectionConfig[];
  examMarksPerCorrect: number;
  examNegativeMarking: number;
  initialRemainingSeconds: number;
  initialActiveSectionIndex: number;
  initialSectionElapsed: Record<string, number>;
  questions: TestQuestion[];
  initialAnswers: Record<string, TestAnswerState>;
}) {
  const router = useRouter();

  // Build ordered sections combining exam profile + any extra question sections
  const sections = useMemo(() => {
    const map = new Map<string, ExamSectionConfig>();
    for (const s of examSections) {
      map.set(s.name.toLowerCase(), s);
    }
    const ordered: ExamSectionConfig[] = [];
    const seen = new Set<string>();

    for (const s of examSections) {
      const hasQs = questions.some(
        (q) => q.section.toLowerCase() === s.name.toLowerCase()
      );
      if (hasQs) {
        ordered.push(s);
        seen.add(s.name.toLowerCase());
      }
    }

    for (const q of questions) {
      const key = q.section.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(
          map.get(key) ?? {
            name: q.section,
            questionCount: questions.filter(
              (x) => x.section.toLowerCase() === key
            ).length,
            timeLimitMinutes: null,
            lockedInOrder: false,
          }
        );
      }
    }
    return ordered;
  }, [examSections, questions]);

  const anySectionLocked = useMemo(
    () => sections.some((s) => s.lockedInOrder),
    [sections]
  );

  const [activeSectionIndex, setActiveSectionIndex] = useState(
    Math.min(initialActiveSectionIndex, Math.max(0, sections.length - 1))
  );
  const [sectionElapsed, setSectionElapsed] = useState<Record<string, number>>(
    initialSectionElapsed
  );
  const [answers, setAnswers] =
    useState<Record<string, TestAnswerState>>(initialAnswers);
  const [remainingSeconds, setRemainingSeconds] = useState(
    initialRemainingSeconds
  );

  // Pick initial question index inside initial section
  const [currentIdx, setCurrentIdx] = useState(() => {
    const secName = sections[initialActiveSectionIndex]?.name;
    if (!secName) return 0;
    const found = questions.findIndex(
      (q) => q.section.toLowerCase() === secName.toLowerCase()
    );
    return found >= 0 ? found : 0;
  });

  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error">(
    "saved"
  );
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmNextSectionIdx, setConfirmNextSectionIdx] = useState<
    number | null
  >(null);

  const pendingRef = useRef<Record<string, PendingDelta>>({});
  const submittingRef = useRef(false);
  const visitedInitialRef = useRef(false);

  const currentQuestion = questions[currentIdx];
  const currentAnswer: TestAnswerState = answers[currentQuestion?.id] ?? {
    selectedOption: null,
    secondsSpent: 0,
    visits: 0,
    markedForReview: false,
    guessedFlag: false,
    confidence: null,
  };

  const activeSection = sections[activeSectionIndex];

  const isSectionAccessible = useCallback(
    (sectionIdx: number) => {
      if (!anySectionLocked) return true;
      return sectionIdx === activeSectionIndex;
    },
    [anySectionLocked, activeSectionIndex]
  );

  const getSectionIndexForQuestion = useCallback(
    (q: TestQuestion) => {
      const idx = sections.findIndex(
        (s) => s.name.toLowerCase() === q.section.toLowerCase()
      );
      return idx >= 0 ? idx : 0;
    },
    [sections]
  );

  const queuePending = useCallback(
    (questionId: string, patch: Partial<PendingDelta>) => {
      const prev = pendingRef.current[questionId] ?? {
        deltaSeconds: 0,
        incrementVisits: 0,
      };
      pendingRef.current[questionId] = {
        ...prev,
        ...patch,
        deltaSeconds: prev.deltaSeconds + (patch.deltaSeconds ?? 0),
        incrementVisits: prev.incrementVisits + (patch.incrementVisits ?? 0),
      };
    },
    []
  );

  const flushAutosave = useCallback(
    async (overrideSectionIdx?: number) => {
      const entries = Object.entries(pendingRef.current);
      if (entries.length === 0 && overrideSectionIdx === undefined) return;

      const snapshot = { ...pendingRef.current };
      pendingRef.current = {};

      const answerUpdates = Object.entries(snapshot).map(
        ([questionId, d]) => ({
          questionId,
          ...d,
        })
      );

      setSaveStatus("saving");
      try {
        const res = await fetch(`/api/attempts/${attemptId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activeSectionIndex: overrideSectionIdx ?? activeSectionIndex,
            sectionElapsedSeconds: sectionElapsed,
            answerUpdates,
          }),
        });

        if (res.status === 409) {
          const data = await res.json().catch(() => ({}));
          if (data.timedOut) {
            router.replace(`/attempts/${attemptId}`);
            return;
          }
        }

        if (!res.ok) {
          throw new Error("Save failed");
        }

        const data = await res.json();
        if (typeof data.serverRemainingSeconds === "number") {
          setRemainingSeconds((prev) =>
            Math.abs(prev - data.serverRemainingSeconds) > 4
              ? data.serverRemainingSeconds
              : prev
          );
        }
        setSaveStatus("saved");
      } catch {
        // Re-merge failed deltas back into pendingRef
        for (const [qId, d] of Object.entries(snapshot)) {
          queuePending(qId, d);
        }
        setSaveStatus("error");
      }
    },
    [attemptId, activeSectionIndex, sectionElapsed, queuePending, router]
  );

  const handleSubmit = useCallback(
    async (timedOut = false) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      try {
        await flushAutosave();
        await fetch(`/api/attempts/${attemptId}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ timedOut }),
        });
        router.replace(`/attempts/${attemptId}`);
      } catch {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [attemptId, flushAutosave, router]
  );

  // Record initial visit once
  useEffect(() => {
    if (!visitedInitialRef.current && currentQuestion) {
      visitedInitialRef.current = true;
      setAnswers((prev) => {
        const existing = prev[currentQuestion.id] ?? {
          selectedOption: null,
          secondsSpent: 0,
          visits: 0,
          markedForReview: false,
          guessedFlag: false,
          confidence: null,
        };
        return {
          ...prev,
          [currentQuestion.id]: {
            ...existing,
            visits: existing.visits + 1,
          },
        };
      });
      queuePending(currentQuestion.id, { incrementVisits: 1 });
    }
  }, [currentQuestion, queuePending]);

  // 1-second countdown + silent per-question & section time tracking
  useEffect(() => {
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          void handleSubmit(true);
          return 0;
        }
        return prev - 1;
      });

      if (currentQuestion) {
        setAnswers((prev) => {
          const existing = prev[currentQuestion.id] ?? {
            selectedOption: null,
            secondsSpent: 0,
            visits: 1,
            markedForReview: false,
            guessedFlag: false,
            confidence: null,
          };
          return {
            ...prev,
            [currentQuestion.id]: {
              ...existing,
              secondsSpent: existing.secondsSpent + 1,
            },
          };
        });
        queuePending(currentQuestion.id, { deltaSeconds: 1 });
      }

      if (activeSection) {
        setSectionElapsed((prev) => {
          const nextVal = (prev[activeSection.name] ?? 0) + 1;
          const limitSec = activeSection.timeLimitMinutes
            ? activeSection.timeLimitMinutes * 60
            : null;
          if (limitSec && nextVal >= limitSec) {
            if (activeSectionIndex < sections.length - 1) {
              const nextSecIdx = activeSectionIndex + 1;
              setActiveSectionIndex(nextSecIdx);
              const nextSecName = sections[nextSecIdx].name;
              const nextQIdx = questions.findIndex(
                (q) => q.section.toLowerCase() === nextSecName.toLowerCase()
              );
              if (nextQIdx >= 0) setCurrentIdx(nextQIdx);
            } else {
              void handleSubmit(true);
            }
          }
          return {
            ...prev,
            [activeSection.name]: nextVal,
          };
        });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [
    currentQuestion,
    activeSection,
    activeSectionIndex,
    sections,
    questions,
    queuePending,
    handleSubmit,
  ]);

  // Periodic autosave every 10 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      void flushAutosave();
    }, 10000);
    return () => clearInterval(interval);
  }, [flushAutosave]);

  // Beacon flush on unload / tab hide
  useEffect(() => {
    const sendBeaconFlush = () => {
      const entries = Object.entries(pendingRef.current);
      if (entries.length === 0) return;
      const answerUpdates = entries.map(([questionId, d]) => ({
        questionId,
        ...d,
      }));
      pendingRef.current = {};
      const blob = new Blob(
        [
          JSON.stringify({
            activeSectionIndex,
            sectionElapsedSeconds: sectionElapsed,
            answerUpdates,
          }),
        ],
        { type: "application/json" }
      );
      navigator.sendBeacon(`/api/attempts/${attemptId}`, blob);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        sendBeaconFlush();
      }
    };

    window.addEventListener("beforeunload", sendBeaconFlush);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("beforeunload", sendBeaconFlush);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [attemptId, activeSectionIndex, sectionElapsed]);

  function navigateToQuestion(idx: number) {
    const target = questions[idx];
    if (!target) return;

    const targetSecIdx = getSectionIndexForQuestion(target);
    if (!isSectionAccessible(targetSecIdx)) {
      if (targetSecIdx === activeSectionIndex + 1 && anySectionLocked) {
        setConfirmNextSectionIdx(targetSecIdx);
      }
      return;
    }

    if (!anySectionLocked && targetSecIdx !== activeSectionIndex) {
      setActiveSectionIndex(targetSecIdx);
    }

    setCurrentIdx(idx);
    setAnswers((prev) => {
      const existing = prev[target.id] ?? {
        selectedOption: null,
        secondsSpent: 0,
        visits: 0,
        markedForReview: false,
        guessedFlag: false,
        confidence: null,
      };
      return {
        ...prev,
        [target.id]: {
          ...existing,
          visits: existing.visits + 1,
        },
      };
    });
    queuePending(target.id, { incrementVisits: 1 });
    void flushAutosave();
  }

  function switchSection(sectionIdx: number) {
    if (sectionIdx === activeSectionIndex) return;
    if (anySectionLocked) {
      if (sectionIdx === activeSectionIndex + 1) {
        setConfirmNextSectionIdx(sectionIdx);
      }
      return;
    }
    setActiveSectionIndex(sectionIdx);
    const secName = sections[sectionIdx]?.name;
    const firstIdx = questions.findIndex(
      (q) => q.section.toLowerCase() === secName?.toLowerCase()
    );
    if (firstIdx >= 0) navigateToQuestion(firstIdx);
  }

  function confirmMoveToLockedSection() {
    if (confirmNextSectionIdx === null) return;
    const nextIdx = confirmNextSectionIdx;
    setConfirmNextSectionIdx(null);
    setActiveSectionIndex(nextIdx);
    const secName = sections[nextIdx]?.name;
    const firstIdx = questions.findIndex(
      (q) => q.section.toLowerCase() === secName?.toLowerCase()
    );
    if (firstIdx >= 0) {
      setCurrentIdx(firstIdx);
      const target = questions[firstIdx];
      queuePending(target.id, { incrementVisits: 1 });
    }
    void flushAutosave(nextIdx);
  }

  function selectOption(optionKey: string) {
    if (!currentQuestion) return;
    const nextResp: StoredUserResponse = { type: "MCQ", value: optionKey };
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        ...currentAnswer,
        selectedOption: nextResp,
      },
    }));
    queuePending(currentQuestion.id, { selectedOption: nextResp });
  }

  function clearResponse() {
    if (!currentQuestion) return;
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        ...currentAnswer,
        selectedOption: null,
      },
    }));
    queuePending(currentQuestion.id, { selectedOption: null });
    void flushAutosave();
  }

  function toggleMarkForReview(andAdvance = false) {
    if (!currentQuestion) return;
    const nextMarked = andAdvance ? true : !currentAnswer.markedForReview;
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        ...currentAnswer,
        markedForReview: nextMarked,
      },
    }));
    queuePending(currentQuestion.id, { markedForReview: nextMarked });
    if (andAdvance && currentIdx < questions.length - 1) {
      const nextQ = questions[currentIdx + 1];
      if (isSectionAccessible(getSectionIndexForQuestion(nextQ))) {
        navigateToQuestion(currentIdx + 1);
        return;
      }
    }
    void flushAutosave();
  }

  function toggleGuessed() {
    if (!currentQuestion) return;
    const next = !currentAnswer.guessedFlag;
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: { ...currentAnswer, guessedFlag: next },
    }));
    queuePending(currentQuestion.id, { guessedFlag: next });
  }

  function setConfidence(level: ConfidenceLevel) {
    if (!currentQuestion) return;
    const next = currentAnswer.confidence === level ? null : level;
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: { ...currentAnswer, confidence: next },
    }));
    queuePending(currentQuestion.id, { confidence: next });
  }

  // Palette summary counts
  const paletteStats = useMemo(() => {
    let answered = 0;
    let markedOnly = 0;
    let answeredAndMarked = 0;
    let visitedUnanswered = 0;
    let notVisited = 0;

    for (const q of questions) {
      const a = answers[q.id];
      const hasAns = Boolean(a?.selectedOption);
      const marked = Boolean(a?.markedForReview);
      const visited = (a?.visits ?? 0) > 0;

      if (hasAns && marked) answeredAndMarked += 1;
      else if (hasAns) answered += 1;
      else if (marked) markedOnly += 1;
      else if (visited) visitedUnanswered += 1;
      else notVisited += 1;
    }

    return {
      answered,
      markedOnly,
      answeredAndMarked,
      visitedUnanswered,
      notVisited,
    };
  }, [questions, answers]);

  if (!currentQuestion) {
    return (
      <div className="p-8 text-center text-slate-600">
        This paper has no questions.
      </div>
    );
  }

  const marking = resolveQuestionMarking({
    questionMarks: currentQuestion.marks,
    questionNegativeMarks: currentQuestion.negativeMarks,
    sectionConfig: activeSection,
    examMarksPerCorrect,
    examNegativeMarking,
  });

  const sectionTimeRemaining = activeSection?.timeLimitMinutes
    ? Math.max(
        0,
        activeSection.timeLimitMinutes * 60 -
          (sectionElapsed[activeSection.name] ?? 0)
      )
    : null;

  const selectedKey =
    currentAnswer.selectedOption?.type === "MCQ"
      ? currentAnswer.selectedOption.value
      : null;

  const timerColor =
    remainingSeconds <= 60
      ? "bg-rose-100 text-rose-800 border-rose-300"
      : remainingSeconds <= 300
        ? "bg-amber-100 text-amber-800 border-amber-300"
        : "bg-slate-900 text-white border-slate-900";

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      {/* Top Exam Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white px-4 py-2.5 shadow-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white">
              {examName}
            </span>
            <h1 className="text-sm font-bold text-slate-900 sm:text-base line-clamp-1">
              {paperTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1 text-xs font-medium ${
                saveStatus === "error"
                  ? "text-rose-600"
                  : saveStatus === "saving"
                    ? "text-amber-600"
                    : "text-emerald-600"
              }`}
            >
              {saveStatus === "error" ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : (
                <Wifi className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {saveStatus === "error"
                  ? "Offline (retrying)"
                  : saveStatus === "saving"
                    ? "Saving..."
                    : "Saved"}
              </span>
            </span>

            {sectionTimeRemaining !== null && (
              <div className="hidden md:flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {activeSection?.name}: {formatDuration(sectionTimeRemaining)}
                </span>
              </div>
            )}

            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 font-mono text-sm font-bold ${timerColor}`}
            >
              <Clock className="h-4 w-4" />
              <span>{formatDuration(remainingSeconds)}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Submit</span>
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="mx-auto mt-2 flex max-w-7xl items-center gap-2 overflow-x-auto pb-1">
          {sections.map((sec, sIdx) => {
            const isActive = sIdx === activeSectionIndex;
            const lockedOut = anySectionLocked && sIdx !== activeSectionIndex;
            const canUnlockNext =
              anySectionLocked && sIdx === activeSectionIndex + 1;

            return (
              <button
                key={sec.name}
                type="button"
                disabled={lockedOut && !canUnlockNext}
                onClick={() => switchSection(sIdx)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? "bg-indigo-600 text-white"
                    : lockedOut
                      ? canUnlockNext
                        ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer"
                        : "bg-slate-100 text-slate-400 cursor-not-allowed"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                }`}
              >
                {lockedOut && <Lock className="h-3 w-3" />}
                <span>{sec.name}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-4 p-4 lg:grid-cols-12">
        {/* Question Area */}
        <div className="lg:col-span-8 xl:col-span-9 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-6 py-3.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                Question {currentQuestion.questionNumber}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {currentQuestion.section}
              </span>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                {currentQuestion.topic}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold">
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-700">
                +{marking.marks}
              </span>
              <span className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700">
                -{marking.negativeMarks}
              </span>
            </div>
          </div>

          <div className="flex-1 px-6 py-5 space-y-6">
            <div className="text-slate-900 text-[15px] leading-relaxed space-y-3">
              {currentQuestion.passageText && (
                <div className="rounded-xl border-l-4 border-indigo-400 bg-indigo-50/50 p-4 text-sm text-slate-800">
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-indigo-700">
                    Passage / Directions
                  </div>
                  <MathMarkdown
                    content={currentQuestion.passageText}
                    className="text-sm"
                  />
                </div>
              )}
              <MathMarkdown content={currentQuestion.text} />
              {currentQuestion.imageUrl && (
                <div className="rounded-xl border border-slate-200 bg-white p-2 inline-block max-w-full">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={currentQuestion.imageUrl}
                    alt={`Diagram for Question ${currentQuestion.questionNumber}`}
                    className="max-h-96 w-auto max-w-full object-contain rounded-lg"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              {currentQuestion.options.map((opt) => {
                const selected = selectedKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => selectOption(opt.key)}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition cursor-pointer ${
                      selected
                        ? "border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        selected
                          ? "bg-indigo-600 text-white"
                          : "border border-slate-300 bg-slate-50 text-slate-700"
                      }`}
                    >
                      {opt.key}
                    </span>
                    <div className="flex-1 text-sm text-slate-800">
                      <MathMarkdown content={opt.text} />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Lightweight confidence & guess tags */}
            <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentAnswer.guessedFlag}
                  onChange={toggleGuessed}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <Flag className="h-3.5 w-3.5 text-amber-500" />
                <span>Mark as guess</span>
              </label>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">Confidence:</span>
                {(["high", "medium", "low"] as ConfidenceLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setConfidence(lvl)}
                    className={`rounded-md px-2 py-0.5 capitalize cursor-pointer ${
                      currentAnswer.confidence === lvl
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom Navigation Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 rounded-b-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={clearResponse}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear Response
              </button>
              <button
                type="button"
                onClick={() => toggleMarkForReview(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100 cursor-pointer"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Mark for Review & Next
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={
                  currentIdx === 0 ||
                  !isSectionAccessible(
                    getSectionIndexForQuestion(questions[currentIdx - 1])
                  )
                }
                onClick={() => navigateToQuestion(currentIdx - 1)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </button>
              <button
                type="button"
                disabled={currentIdx >= questions.length - 1}
                onClick={() => {
                  const nextQ = questions[currentIdx + 1];
                  if (nextQ) {
                    navigateToQuestion(currentIdx + 1);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
              >
                <span>Save & Next</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Question Palette Sidebar */}
        <aside className="lg:col-span-4 xl:col-span-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col gap-4 h-fit lg:sticky lg:top-28">
          <h2 className="text-sm font-bold text-slate-900">Question Palette</h2>

          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-700">
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-emerald-600 text-white inline-flex items-center justify-center text-[10px] font-bold">
                {paletteStats.answered}
              </span>
              <span>Answered</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-violet-600 text-white inline-flex items-center justify-center text-[10px] font-bold">
                {paletteStats.markedOnly}
              </span>
              <span>Marked</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-indigo-600 ring-2 ring-amber-400 text-white inline-flex items-center justify-center text-[10px] font-bold">
                {paletteStats.answeredAndMarked}
              </span>
              <span>Ans + Marked</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded border border-rose-300 bg-rose-50 text-rose-700 inline-flex items-center justify-center text-[10px] font-bold">
                {paletteStats.visitedUnanswered}
              </span>
              <span>Unanswered</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded border border-slate-300 bg-slate-100 text-slate-600 inline-flex items-center justify-center text-[10px] font-bold">
                {paletteStats.notVisited}
              </span>
              <span>Not Visited</span>
            </div>
          </div>

          <div className="max-h-[52vh] overflow-y-auto space-y-4 pr-1">
            {sections.map((sec, sIdx) => {
              const secQuestions = questions
                .map((q, idx) => ({ q, idx }))
                .filter(
                  ({ q }) =>
                    q.section.toLowerCase() === sec.name.toLowerCase()
                );
              const accessible = isSectionAccessible(sIdx);

              return (
                <div key={sec.name} className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                    <span>{sec.name}</span>
                    {!accessible && <Lock className="h-3 w-3 text-slate-400" />}
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {secQuestions.map(({ q, idx }) => {
                      const a = answers[q.id];
                      const hasAns = Boolean(a?.selectedOption);
                      const marked = Boolean(a?.markedForReview);
                      const visited = (a?.visits ?? 0) > 0;
                      const isCurrent = idx === currentIdx;

                      let style =
                        "border border-slate-200 bg-slate-100 text-slate-700";
                      if (hasAns && marked) {
                        style =
                          "bg-indigo-600 text-white ring-2 ring-amber-400";
                      } else if (hasAns) {
                        style = "bg-emerald-600 text-white";
                      } else if (marked) {
                        style = "bg-violet-600 text-white";
                      } else if (visited) {
                        style =
                          "border border-rose-300 bg-rose-50 text-rose-700";
                      }

                      return (
                        <button
                          key={q.id}
                          type="button"
                          disabled={!accessible}
                          onClick={() => navigateToQuestion(idx)}
                          className={`h-8 rounded-lg text-xs font-bold transition ${style} ${
                            isCurrent ? "ring-2 ring-slate-900 ring-offset-1" : ""
                          } ${!accessible ? "opacity-40 cursor-not-allowed" : "cursor-pointer hover:opacity-90"}`}
                        >
                          {q.questionNumber}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Confirm Next Locked Section Modal */}
      {confirmNextSectionIdx !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="text-base font-bold">
                Switch to {sections[confirmNextSectionIdx]?.name}?
              </h3>
            </div>
            <p className="text-sm text-slate-600">
              Sections in {examName} are locked in order. Once you leave{" "}
              <strong>{activeSection?.name}</strong>, you cannot return to edit
              its answers.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmNextSectionIdx(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Stay Here
              </button>
              <button
                type="button"
                onClick={confirmMoveToLockedSection}
                className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                Lock & Proceed
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-slate-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <h3 className="text-lg font-bold">Submit Exam?</h3>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
              <div>
                <div className="text-lg font-bold text-emerald-700">
                  {paletteStats.answered + paletteStats.answeredAndMarked}
                </div>
                <div className="text-slate-500">Answered</div>
              </div>
              <div>
                <div className="text-lg font-bold text-violet-700">
                  {paletteStats.markedOnly + paletteStats.answeredAndMarked}
                </div>
                <div className="text-slate-500">Marked</div>
              </div>
              <div>
                <div className="text-lg font-bold text-slate-700">
                  {questions.length -
                    (paletteStats.answered + paletteStats.answeredAndMarked)}
                </div>
                <div className="text-slate-500">Unanswered</div>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Once submitted, your score will be calculated immediately with
              negative marking applied.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowSubmitModal(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Continue Test
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit(false)}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? "Submitting..." : "Confirm Submit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
