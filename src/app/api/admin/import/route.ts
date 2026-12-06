import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { exams } from "@/db/schema";
import { getApiAdmin } from "@/lib/session";
import {
  getAiUsageSummary,
  getCachedAiResponse,
  hashAiInput,
  setCachedAiResponse,
} from "@/lib/ai-guard";
import { AiQuotaError, runWithGeminiKey } from "@/lib/ai-keys";
import {
  extractAnswerKeyFromPdf,
  extractQuestionsWithGemini,
  type ExtractedQuestion,
} from "@/lib/gemini";
import { parseAnswerKeyText } from "@/lib/answer-key-parser";
import { resolveQuestionMarking } from "@/lib/scoring";

export const maxDuration = 60;

const MAX_PDF_BYTES = 4 * 1024 * 1024;

interface CachedExtractionPayload {
  questions: ExtractedQuestion[];
  embeddedAnswers: Record<number, string>;
}

export async function POST(request: Request) {
  const authResult = await getApiAdmin();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json(
      { error: "Expected multipart form data." },
      { status: 400 }
    );
  }

  const examId = String(formData.get("examId") ?? "").trim();
  const rawText = String(formData.get("rawText") ?? "").trim();
  const questionPageRange = String(
    formData.get("questionPageRange") ?? ""
  ).trim();
  const answerKeyText = String(formData.get("answerKeyText") ?? "").trim();
  const pdfFile = formData.get("pdf");
  const answerKeyPdf = formData.get("answerKeyPdf");

  if (!examId) {
    return NextResponse.json(
      { error: "Please select an exam profile." },
      { status: 400 }
    );
  }

  const [exam] = await db
    .select()
    .from(exams)
    .where(eq(exams.id, examId))
    .limit(1);

  if (!exam) {
    return NextResponse.json(
      { error: "Selected exam profile does not exist." },
      { status: 404 }
    );
  }

  let pdfBuffer: Buffer | undefined;
  let pdfHashPayload: string | Buffer = rawText;

  if (pdfFile instanceof File && pdfFile.size > 0) {
    if (pdfFile.size > MAX_PDF_BYTES) {
      return NextResponse.json(
        {
          error:
            "PDF exceeds 4 MB upload limit. Please compress/split the PDF or paste the extracted text.",
        },
        { status: 413 }
      );
    }
    pdfBuffer = Buffer.from(await pdfFile.arrayBuffer());
    pdfHashPayload = pdfBuffer;
  } else if (!rawText) {
    return NextResponse.json(
      { error: "Upload a PDF file or paste the PYQ text." },
      { status: 400 }
    );
  }

  const extractionCacheKey = hashAiInput(
    `import_pyq_v5:${exam.id}:${exam.updatedAt.toISOString()}:${questionPageRange}`,
    pdfHashPayload
  );

  let extractionResult =
    await getCachedAiResponse<CachedExtractionPayload>(extractionCacheKey);
  let usedCache = Boolean(extractionResult);
  let keyUsed: { source: "personal" | "shared" | "cache"; label: string } = {
    source: "cache",
    label: "AI Cache",
  };

  if (!extractionResult) {
    try {
      const run = await runWithGeminiKey({
        userId: authResult.user.id,
        dailyAiLimit: authResult.user.dailyAiLimit,
        action: "import_pyq",
        fn: (apiKey) =>
          extractQuestionsWithGemini({
            examName: exam.name,
            sections: exam.sections,
            defaultMarks: exam.marksPerCorrect,
            allowedTypes: exam.allowedQuestionTypes,
            pdfBuffer,
            questionPageRange,
            rawText: rawText || undefined,
            apiKey,
          }),
      });
      extractionResult = run.result;
      keyUsed = run.keyUsed;
      await setCachedAiResponse(
        extractionCacheKey,
        "import_pyq_v5",
        extractionResult
      );
    } catch (err) {
      if (err instanceof AiQuotaError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      const msg =
        err instanceof Error ? err.message : "Failed to parse PYQ with Gemini.";
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  }

  const extractedQuestions = extractionResult.questions;

  const answerMap: Record<number, string> = parseAnswerKeyText(answerKeyText);

  if (answerKeyPdf instanceof File && answerKeyPdf.size > 0) {
    if (answerKeyPdf.size > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: "Answer key PDF exceeds 4 MB limit." },
        { status: 413 }
      );
    }
    const akBuf = Buffer.from(await answerKeyPdf.arrayBuffer());
    const akCacheKey = hashAiInput("import_answer_key", akBuf);
    let pdfAnswers =
      await getCachedAiResponse<Record<number, string>>(akCacheKey);

    if (!pdfAnswers) {
      try {
        const run = await runWithGeminiKey({
          userId: authResult.user.id,
          dailyAiLimit: authResult.user.dailyAiLimit,
          action: "import_answer_key",
          fn: (apiKey) =>
            extractAnswerKeyFromPdf(akBuf.toString("base64"), apiKey),
        });
        pdfAnswers = run.result;
        keyUsed = run.keyUsed;
        await setCachedAiResponse(akCacheKey, "import_answer_key", pdfAnswers);
        usedCache = false;
      } catch (err) {
        if (err instanceof AiQuotaError) {
          return NextResponse.json(
            { error: err.message },
            { status: err.status }
          );
        }
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to parse answer key PDF.";
        return NextResponse.json({ error: msg }, { status: 500 });
      }
    }

    for (const [qNumStr, ans] of Object.entries(pdfAnswers)) {
      const qNum = Number(qNumStr);
      if (!answerMap[qNum]) {
        answerMap[qNum] = ans;
      }
    }
  }

  for (const [qNumStr, ans] of Object.entries(
    extractionResult.embeddedAnswers ?? {}
  )) {
    const qNum = Number(qNumStr);
    if (!answerMap[qNum]) {
      answerMap[qNum] = ans;
    }
  }

  let matchedAnswers = 0;
  let uncertainCount = 0;

  const reviewQuestions = extractedQuestions.map((q) => {
    const matched =
      answerMap[q.number] ??
      (q.extractedAnswer && /^[A-E]$/i.test(q.extractedAnswer.trim())
        ? q.extractedAnswer.trim().toUpperCase()
        : "");

    if (matched) matchedAnswers += 1;

    const sectionCfg = exam.sections.find(
      (s) => s.name.toLowerCase() === q.section.toLowerCase()
    );

    const { marks, negativeMarks } = resolveQuestionMarking({
      questionMarks: q.marks,
      questionNegativeMarks: null,
      sectionConfig: sectionCfg,
      examMarksPerCorrect: exam.marksPerCorrect,
      examNegativeMarking: exam.negativeMarking,
    });

    const reasons: string[] = [];
    if (q.uncertain && q.uncertaintyReason) {
      reasons.push(q.uncertaintyReason);
    } else if (q.uncertain) {
      reasons.push("Model flagged low confidence on transcription.");
    }
    if (!matched) {
      reasons.push("No matching answer found in answer key.");
    }
    if (q.type === "MCQ" && q.options.length < 2) {
      reasons.push("Fewer than 2 options extracted.");
    }

    const isUncertain = reasons.length > 0;
    if (isUncertain) uncertainCount += 1;

    const normalizedOptions =
      q.options.length > 0
        ? q.options.map((opt, idx) => ({
            key:
              opt.key.trim().toUpperCase() ||
              String.fromCharCode(65 + idx),
            text: opt.text,
          }))
        : [
            { key: "A", text: "" },
            { key: "B", text: "" },
            { key: "C", text: "" },
            { key: "D", text: "" },
          ];

    return {
      questionNumber: q.number,
      section: sectionCfg?.name ?? q.section,
      topic: q.topic || "General",
      subtopic: q.subtopic ?? null,
      passageText: q.passageText ?? null,
      orderInGroup: q.orderInGroup ?? null,
      text: q.text,
      imageUrl: null as string | null,
      hasDiagram: Boolean(q.hasDiagram),
      pdfPage: q.pdfPage ?? null,
      diagramBox: q.diagramBox ?? null,
      options: normalizedOptions,
      correctAnswer: {
        type: "MCQ" as const,
        value: matched || normalizedOptions[0]?.key || "A",
      },
      hasMatchedAnswer: Boolean(matched),
      marks,
      negativeMarks,
      expectedSeconds: q.expectedSeconds || 90,
      type: (exam.allowedQuestionTypes.includes(q.type)
        ? q.type
        : "MCQ") as "MCQ" | "MSQ" | "NAT",
      uncertain: isUncertain,
      uncertaintyReason: reasons.join(" "),
    };
  });

  const aiQuota = await getAiUsageSummary(
    authResult.user.id,
    authResult.user.dailyAiLimit
  );

  return NextResponse.json({
    questions: reviewQuestions,
    stats: {
      total: reviewQuestions.length,
      matchedAnswers,
      uncertainCount,
      cached: usedCache,
      keyUsed,
      aiQuota,
    },
  });
}
