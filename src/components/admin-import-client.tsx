"use client";

import { useState } from "react";
import { FileUp, Loader2, Sparkles, FileText } from "lucide-react";
import {
  PaperEditor,
  type EditableQuestion,
  type ExamOption,
} from "@/components/paper-editor";
import { KeyHotswapBar } from "@/components/key-hotswap-bar";

export function AdminImportClient({ exams }: { exams: ExamOption[] }) {
  const [examId, setExamId] = useState(exams[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const [source, setSource] = useState<"real" | "generated">("real");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [questionPageRange, setQuestionPageRange] = useState("");
  const [rawText, setRawText] = useState("");
  const [answerKeyText, setAnswerKeyText] = useState("");
  const [answerKeyPdf, setAnswerKeyPdf] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reviewQuestions, setReviewQuestions] = useState<
    EditableQuestion[] | null
  >(null);
  const [importMeta, setImportMeta] = useState<{
    total: number;
    matchedAnswers: number;
    uncertainCount: number;
    cached: boolean;
  } | null>(null);

  async function handleExtract(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!examId) {
      setError("Select an exam profile.");
      return;
    }
    if (!pdfFile && !rawText.trim()) {
      setError("Upload a PYQ PDF or paste the paper text.");
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("examId", examId);
      if (pdfFile) formData.append("pdf", pdfFile);
      if (questionPageRange.trim()) {
        formData.append("questionPageRange", questionPageRange.trim());
      }
      if (rawText.trim()) formData.append("rawText", rawText);
      if (answerKeyText.trim()) formData.append("answerKeyText", answerKeyText);
      if (answerKeyPdf) formData.append("answerKeyPdf", answerKeyPdf);

      const res = await fetch("/api/admin/import", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Import failed.");
        return;
      }

      setReviewQuestions(data.questions);
      setImportMeta(data.stats);
    } finally {
      setLoading(false);
    }
  }

  function handleStartBlank() {
    const selectedExam = exams.find((ex) => ex.id === examId) ?? exams[0];
    setReviewQuestions([
      {
        questionNumber: 1,
        section: selectedExam?.sections[0]?.name ?? "General",
        topic: "General",
        subtopic: null,
        text: "",
        imageUrl: null,
        hasDiagram: false,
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
    setImportMeta(null);
  }

  if (reviewQuestions) {
    return (
      <PaperEditor
        mode="create"
        exams={exams}
        initialExamId={examId}
        initialTitle={
          title.trim() ||
          `${exams.find((e) => e.id === examId)?.name ?? "Exam"} PYQ ${year || ""}`.trim()
        }
        initialYear={year ? Number(year) : null}
        initialSource={source}
        initialQuestions={reviewQuestions}
        importMeta={importMeta}
        pdfFile={pdfFile}
        onReset={() => {
          setReviewQuestions(null);
          setImportMeta(null);
        }}
      />
    );
  }

  return (
    <form
      onSubmit={handleExtract}
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6"
    >
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <KeyHotswapBar />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700">
            Paper Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. AFCAT-II 2025 (23 Aug Shift 1)"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Year
            </label>
            <input
              type="number"
              min={1980}
              max={2100}
              value={year}
              onChange={(e) => setYear(e.target.value)}
              placeholder="2025"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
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
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FileUp className="h-4 w-4 text-indigo-600" />
            <span>1. Question Paper (PDF or Pasted Text)</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">
                Upload Question Paper PDF (max 4 MB)
              </label>
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                className="mt-1.5 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
              />
            </div>

            <div>
              <label
                className="block text-xs font-medium text-slate-700"
                title="Skip solution pages at the end to save Gemini tokens"
              >
                Question Pages (optional)
              </label>
              <input
                type="text"
                value={questionPageRange}
                onChange={(e) => setQuestionPageRange(e.target.value)}
                placeholder="e.g. 1-6"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Tip: For solved papers with explanations at the end, set Question
            Pages (e.g. <code>1-6</code>) and paste the answer key on the right
            to cut token usage by ~40%+. Diagrams are auto-cropped locally from
            your PDF.
          </p>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Or Paste Question Text
            </label>
            <textarea
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste raw PYQ text here if not uploading a PDF..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-xs font-mono"
            />
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FileText className="h-4 w-4 text-emerald-600" />
            <span>2. Answer Key (Matched by Question Number)</span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Paste Answer Key (recommended — instant, zero AI tokens)
            </label>
            <textarea
              rows={7}
              value={answerKeyText}
              onChange={(e) => setAnswerKeyText(e.target.value)}
              placeholder={`Examples:\n1. A  2. C  3. B  4. D\nQ5: A\n6) C`}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Or Upload Official Answer Key PDF (optional, max 4 MB)
            </label>
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setAnswerKeyPdf(e.target.files?.[0] ?? null)}
              className="mt-1.5 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-emerald-700 hover:file:bg-emerald-100"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={handleStartBlank}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Create Manually Without AI
        </button>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Extracting with Gemini...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>Extract & Review Questions</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
