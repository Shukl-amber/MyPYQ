import "server-only";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { ExamSectionConfig, QuestionType } from "@/db/schema";
import { buildPdfSlice, splitPdfPages, type PdfChunk } from "@/lib/pdf-chunker";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function getClient(overrideApiKey?: string): GoogleGenAI {
  const apiKey = overrideApiKey?.trim() || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add a personal API key in AI Keys or set GEMINI_API_KEY."
    );
  }
  return new GoogleGenAI({ apiKey });
}

export async function testGeminiApiKey(apiKey: string): Promise<{
  ok: boolean;
  model: string;
  error?: string;
}> {
  try {
    const ai = getClient(apiKey);
    await ai.models.generateContent({
      model: DEFAULT_MODEL,
      contents: "Reply with OK",
      config: {
        maxOutputTokens: 8,
        temperature: 0,
      },
    });
    return { ok: true, model: DEFAULT_MODEL };
  } catch (err) {
    const raw = err instanceof Error ? err.message : "Key verification failed";
    return {
      ok: false,
      model: DEFAULT_MODEL,
      error: raw.replace(/AIza[0-9A-Za-z_-]{20,}/g, "AIza••••"),
    };
  }
}

export const ExtractedQuestionSchema = z.object({
  number: z.number().int().positive(),
  section: z.string().min(1),
  topic: z.string().min(1).default("General"),
  subtopic: z.string().nullable().optional().default(null),
  passageId: z.string().nullable().optional().default(null),
  text: z.string().min(1),
  options: z
    .array(
      z.object({
        key: z.string().min(1),
        text: z.string(),
      })
    )
    .default([]),
  extractedAnswer: z.string().nullable().optional().default(null),
  marks: z.number().nullable().optional().default(null),
  expectedSeconds: z.number().int().positive().default(90),
  type: z.enum(["MCQ", "MSQ", "NAT"]).default("MCQ"),
  hasDiagram: z.boolean().optional().default(false),
  diagramPage: z.number().int().positive().nullable().optional().default(null),
  diagramBox: z.array(z.number()).length(4).nullable().optional().default(null),
  uncertain: z.boolean().default(false),
  uncertaintyReason: z.string().nullable().optional().default(null),
});

export const ExtractedChunkSchema = z.object({
  passages: z
    .array(
      z.object({
        id: z.string().min(1),
        questionNumbers: z.array(z.number().int().positive()).optional().default([]),
        text: z.string().min(1),
      })
    )
    .optional()
    .default([]),
  questions: z.array(ExtractedQuestionSchema).default([]),
  answerKeyEntries: z
    .array(
      z.object({
        number: z.number().int().positive(),
        answer: z.string(),
      })
    )
    .optional()
    .default([]),
});

export type ExtractedQuestion = z.infer<typeof ExtractedQuestionSchema> & {
  pdfPage?: number | null;
  passageText?: string | null;
  orderInGroup?: number | null;
};

const EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    passages: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          questionNumbers: {
            type: "array",
            items: { type: "integer" },
          },
          text: { type: "string" },
        },
        required: ["id", "questionNumbers", "text"],
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          number: { type: "integer" },
          section: { type: "string" },
          topic: { type: "string" },
          subtopic: { type: "string", nullable: true },
          passageId: { type: "string", nullable: true },
          text: { type: "string" },
          options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                key: { type: "string" },
                text: { type: "string" },
              },
              required: ["key", "text"],
            },
          },
          extractedAnswer: { type: "string", nullable: true },
          marks: { type: "number", nullable: true },
          expectedSeconds: { type: "integer" },
          type: { type: "string", enum: ["MCQ", "MSQ", "NAT"] },
          hasDiagram: { type: "boolean" },
          diagramPage: { type: "integer", nullable: true },
          diagramBox: {
            type: "array",
            items: { type: "integer" },
            nullable: true,
          },
          uncertain: { type: "boolean" },
          uncertaintyReason: { type: "string", nullable: true },
        },
        required: [
          "number",
          "section",
          "topic",
          "text",
          "options",
          "expectedSeconds",
          "type",
          "hasDiagram",
          "uncertain",
        ],
      },
    },
    answerKeyEntries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          number: { type: "integer" },
          answer: { type: "string" },
        },
        required: ["number", "answer"],
      },
    },
  },
  required: ["questions"],
} as const;

const ANSWER_KEY_JSON_SCHEMA = {
  type: "object",
  properties: {
    answers: {
      type: "array",
      items: {
        type: "object",
        properties: {
          number: { type: "integer" },
          answer: { type: "string" },
        },
        required: ["number", "answer"],
      },
    },
  },
  required: ["answers"],
} as const;

function buildExtractionSystemInstruction(params: {
  examName: string;
  sections: ExamSectionConfig[];
  defaultMarks: number;
  allowedTypes: QuestionType[];
}): string {
  const sectionNames = params.sections.map((s) => s.name);

  return `You are a concise, accurate academic exam parser for ${params.examName}.
Extract EVERY question visible in the provided content into strict JSON.

TOKEN-EFFICIENCY & COMPLETENESS RULES:
1. Read ALL columns (left, middle, right) top-to-bottom on EVERY page provided. Extract EVERY numbered question across ALL sections (English, Comprehension, General Awareness/GK, Numerical Ability, Reasoning, Core). Never skip or summarize.
2. Preserve exact question numbers as integer "number" in ascending order.
3. Assign "section" to the closest match from: ${JSON.stringify(sectionNames)}. Track headings as they change.
4. SHARED PASSAGES (MANDATORY FULL VERBATIM TEXT): For any Reading Comprehension, Cloze Passage (with blanks like ____(1)____), Data Interpretation set, or "Directions (X-Y)" passage shared across questions:
   - Copy the ENTIRE passage word-for-word (NEVER summarize, truncate, or omit any paragraph!) into "passages[]" ONCE with id "P1", "P2", etc.
   - Populate "questionNumbers" with every question number that depends on that passage (e.g. [11, 12, 13, 14, 15]) AND set "passageId" on each of those questions.
   - If a passage appears in this chunk with its questions starting in the next chunk, still emit the passage in "passages[]" with its "questionNumbers" from the Directions header.
5. VISUAL / DIAGRAM QUESTIONS (DO NOT DESCRIBE IN LENGTH): If a question or its options rely on a diagram, Venn diagram, embedded/water-image figure, chart, or visual pattern:
   - DO NOT write ASCII art or long verbal descriptions of the figure.
   - Set "hasDiagram": true, "diagramPage": the 1-based page index within THIS PDF chunk (e.g. 1 or 2).
   - Set "diagramBox": [ymin, xmin, ymax, xmax] in 0-1000 normalized coordinates. CRITICAL: the box MUST enclose the ENTIRE visual block of the question — from the question number/prompt figure at the top (e.g., figure (X), embedded target shape, or main diagram) ALL the way down to include ALL figure-based options (a)-(d), spanning the FULL width of that column so nothing on the left/right/top is clipped!
   - Keep option "text" concise (e.g., "See figure (a)" if options are purely visual images).
   - Set "uncertain": false if the text + diagramBox are clear; set "uncertain": true only if a text/math part is genuinely unreadable or cut off.
6. SOLUTIONS / ANSWER KEY PAGES: If pages contain "Answer Key and Solutions", DO NOT create questions from explanations. Put (number, answer) pairs in "answerKeyEntries" instead.
7. Format math/formulas in LaTeX ($...$ inline, $$...$$ display). Normalize option keys to "A".."E" and strip "(a)"/"A." prefixes.
8. Set "type" from ${JSON.stringify(params.allowedTypes)}, "marks" if printed else null (default ${params.defaultMarks}), and realistic "expectedSeconds".`;
}

function scoreQuestionCompleteness(q: ExtractedQuestion): number {
  const nonEmptyOpts = q.options.filter((o) => o.text.trim().length > 0).length;
  return (
    nonEmptyOpts * 10 +
    Math.min(q.text.length, 300) / 10 +
    (q.uncertain ? 0 : 25) +
    (q.extractedAnswer ? 5 : 0) +
    (q.diagramBox ? 10 : 0)
  );
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function runWorker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

function chunkText(rawText: string, maxChars = 14000): string[] {
  if (rawText.length <= maxChars) return [rawText];
  const chunks: string[] = [];
  let pos = 0;
  const overlap = 1000;
  while (pos < rawText.length) {
    const end = Math.min(rawText.length, pos + maxChars);
    chunks.push(rawText.slice(pos, end));
    if (end >= rawText.length) break;
    pos = Math.max(pos + 1, end - overlap);
  }
  return chunks;
}

function resolvePassagesAndPages(
  chunk: z.infer<typeof ExtractedChunkSchema>,
  globalPassagesByQuestion: Map<number, { text: string; orderInGroup: number }>,
  pageNumbers?: number[]
): ExtractedQuestion[] {
  const passageMap = new Map(chunk.passages.map((p) => [p.id, p]));
  const localOrderCounter = new Map<string, number>();

  return chunk.questions.map((q) => {
    const localPassage = q.passageId ? passageMap.get(q.passageId) : null;
    const globalPassage = globalPassagesByQuestion.get(q.number);

    let passageText: string | null = null;
    let orderInGroup: number | null = null;

    if (localPassage) {
      passageText = localPassage.text;
      const idxInList = (localPassage.questionNumbers ?? []).indexOf(q.number);
      if (idxInList >= 0) {
        orderInGroup = idxInList + 1;
      } else {
        const nextOrder = (localOrderCounter.get(localPassage.id) ?? 0) + 1;
        localOrderCounter.set(localPassage.id, nextOrder);
        orderInGroup = nextOrder;
      }
    } else if (globalPassage) {
      passageText = globalPassage.text;
      orderInGroup = globalPassage.orderInGroup;
    }

    let pdfPage: number | null = null;
    if (pageNumbers && pageNumbers.length > 0) {
      if (
        q.diagramPage &&
        q.diagramPage >= 1 &&
        q.diagramPage <= pageNumbers.length
      ) {
        pdfPage = pageNumbers[q.diagramPage - 1];
      } else {
        pdfPage = pageNumbers[0];
      }
    }

    return {
      ...q,
      passageText,
      orderInGroup,
      pdfPage,
    };
  });
}

async function extractSingleChunk(params: {
  ai: GoogleGenAI;
  systemInstruction: string;
  examName: string;
  pdfBase64?: string;
  textChunk?: string;
  chunkLabel: string;
}): Promise<z.infer<typeof ExtractedChunkSchema>> {
  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (params.pdfBase64) {
    parts.push({
      inlineData: {
        mimeType: "application/pdf",
        data: params.pdfBase64,
      },
    });
  }

  parts.push({
    text: params.textChunk
      ? `Extract EVERY question from this ${params.examName} PYQ segment (${params.chunkLabel}):\n\n${params.textChunk}`
      : `Extract EVERY question across all columns from this ${params.examName} PDF segment (${params.chunkLabel}). Use "passages" for shared passages and "diagramBox" for diagrams.`,
  });

  const response = await params.ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: [{ role: "user", parts }],
    config: {
      systemInstruction: params.systemInstruction,
      responseMimeType: "application/json",
      responseJsonSchema: EXTRACTION_JSON_SCHEMA,
      temperature: 0.1,
      maxOutputTokens: 65536,
    },
  });

  const rawJson = response.text;
  if (!rawJson) {
    throw new Error(`Gemini returned an empty response for ${params.chunkLabel}.`);
  }

  return ExtractedChunkSchema.parse(JSON.parse(rawJson));
}

export async function extractQuestionsWithGemini(params: {
  examName: string;
  sections: ExamSectionConfig[];
  defaultMarks: number;
  allowedTypes: QuestionType[];
  pdfBuffer?: Buffer;
  questionPageRange?: string;
  rawText?: string;
  apiKey?: string;
}): Promise<{
  questions: ExtractedQuestion[];
  embeddedAnswers: Record<number, string>;
}> {
  const ai = getClient(params.apiKey);
  const systemInstruction = buildExtractionSystemInstruction(params);

  const collectedSets: Array<{
    parsed: z.infer<typeof ExtractedChunkSchema>;
    pageNumbers?: number[];
  }> = [];

  if (params.pdfBuffer) {
    const { chunks } = await splitPdfPages(params.pdfBuffer, {
      pagesPerChunk: 2,
      pageRange: params.questionPageRange,
    });

    const primaryResults = await mapWithConcurrency(chunks, 4, async (chunk) => ({
      chunk,
      parsed: await extractSingleChunk({
        ai,
        systemInstruction,
        examName: params.examName,
        pdfBase64: chunk.base64,
        chunkLabel: `pages ${chunk.pageNumbers.join(",")}`,
      }),
    }));

    for (const item of primaryResults) {
      collectedSets.push({
        parsed: item.parsed,
        pageNumbers: item.chunk.pageNumbers,
      });
    }

    // Only fetch a boundary slice if a chunk ended with an incomplete question (<2 options)
    const boundaryChunks: PdfChunk[] = [];
    for (let i = 0; i < primaryResults.length - 1; i++) {
      const curr = primaryResults[i];
      const next = primaryResults[i + 1];
      const lastQ = curr.parsed.questions[curr.parsed.questions.length - 1];
      const firstNextQ = next.parsed.questions[0];
      const lastPageCurr =
        curr.chunk.pageNumbers[curr.chunk.pageNumbers.length - 1];
      const firstPageNext = next.chunk.pageNumbers[0];

      if (
        (lastQ && lastQ.options.length < 2) ||
        (firstNextQ && firstNextQ.options.length < 2)
      ) {
        boundaryChunks.push(
          await buildPdfSlice(params.pdfBuffer, [lastPageCurr, firstPageNext])
        );
      }
    }

    if (boundaryChunks.length > 0) {
      const boundaryResults = await mapWithConcurrency(
        boundaryChunks,
        3,
        async (chunk) => ({
          chunk,
          parsed: await extractSingleChunk({
            ai,
            systemInstruction,
            examName: params.examName,
            pdfBase64: chunk.base64,
            chunkLabel: `boundary pages ${chunk.pageNumbers.join(",")}`,
          }),
        })
      );
      for (const item of boundaryResults) {
        collectedSets.push({
          parsed: item.parsed,
          pageNumbers: item.chunk.pageNumbers,
        });
      }
    }
  } else if (params.rawText?.trim()) {
    const textChunks = chunkText(params.rawText.trim());
    const results = await mapWithConcurrency(
      textChunks.map((t, idx) => ({ t, idx })),
      3,
      ({ t, idx }) =>
        extractSingleChunk({
          ai,
          systemInstruction,
          examName: params.examName,
          textChunk: t,
          chunkLabel: `part ${idx + 1}/${textChunks.length}`,
        })
    );
    for (const parsed of results) {
      collectedSets.push({ parsed });
    }
  }

  const embeddedAnswers: Record<number, string> = {};
  const globalPassagesByQuestion = new Map<
    number,
    { text: string; orderInGroup: number }
  >();
  const mergedByNumber = new Map<number, ExtractedQuestion>();

  for (const { parsed } of collectedSets) {
    for (const p of parsed.passages) {
      const qNums = p.questionNumbers ?? [];
      for (let i = 0; i < qNums.length; i++) {
        const qNum = qNums[i];
        const existingP = globalPassagesByQuestion.get(qNum);
        if (!existingP || p.text.length > existingP.text.length) {
          globalPassagesByQuestion.set(qNum, {
            text: p.text,
            orderInGroup: i + 1,
          });
        }
      }
    }
  }

  for (const { parsed, pageNumbers } of collectedSets) {
    for (const ak of parsed.answerKeyEntries) {
      const clean = ak.answer.trim().toUpperCase();
      if (/^[A-E]$/.test(clean) && !embeddedAnswers[ak.number]) {
        embeddedAnswers[ak.number] = clean;
      }
    }

    const resolvedQuestions = resolvePassagesAndPages(
      parsed,
      globalPassagesByQuestion,
      pageNumbers
    );
    for (const q of resolvedQuestions) {
      if (q.extractedAnswer && /^[A-E]$/i.test(q.extractedAnswer.trim())) {
        const clean = q.extractedAnswer.trim().toUpperCase();
        if (!embeddedAnswers[q.number]) {
          embeddedAnswers[q.number] = clean;
        }
      }

      const existing = mergedByNumber.get(q.number);
      if (!existing) {
        mergedByNumber.set(q.number, q);
      } else if (
        scoreQuestionCompleteness(q) > scoreQuestionCompleteness(existing)
      ) {
        mergedByNumber.set(q.number, {
          ...q,
          extractedAnswer: q.extractedAnswer ?? existing.extractedAnswer,
        });
      }
    }
  }

  const questions = [...mergedByNumber.values()].sort(
    (a, b) => a.number - b.number
  );

  return { questions, embeddedAnswers };
}

export async function extractAnswerKeyFromPdf(
  pdfBase64: string,
  apiKey?: string
): Promise<Record<number, string>> {
  const ai = getClient(apiKey);

  const response = await ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: "application/pdf",
              data: pdfBase64,
            },
          },
          {
            text: "Extract the question number to correct answer option mapping from this official answer key PDF. Normalize options to uppercase A/B/C/D/E where applicable.",
          },
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: ANSWER_KEY_JSON_SCHEMA,
      temperature: 0,
      maxOutputTokens: 32768,
    },
  });

  const rawJson = response.text;
  if (!rawJson) return {};

  const schema = z.object({
    answers: z.array(
      z.object({
        number: z.number().int().positive(),
        answer: z.string(),
      })
    ),
  });

  const parsed = schema.parse(JSON.parse(rawJson));
  const map: Record<number, string> = {};
  for (const item of parsed.answers) {
    const clean = item.answer.trim().toUpperCase();
    if (/^[A-E]$/.test(clean)) {
      map[item.number] = clean;
    }
  }
  return map;
}

export interface MissedQuestionExplainInput {
  questionId: string;
  questionNumber: number;
  section: string;
  topic: string;
  text: string;
  imageUrl?: string | null;
  options: Array<{ key: string; text: string }>;
  correctAnswer: string;
  userAnswer: string | null;
}

export interface GeneratedExplanationItem {
  questionId: string;
  shortExplanation: string;
  detailedExplanation: string;
}

const EXPLAIN_BATCH_SCHEMA = {
  type: "object",
  properties: {
    explanations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          questionId: { type: "string" },
          shortExplanation: { type: "string" },
          detailedExplanation: { type: "string" },
        },
        required: ["questionId", "shortExplanation", "detailedExplanation"],
      },
    },
  },
  required: ["explanations"],
} as const;

export async function generateMissedExplanationsBatch(params: {
  examName: string;
  items: MissedQuestionExplainInput[];
  apiKey?: string;
}): Promise<GeneratedExplanationItem[]> {
  if (params.items.length === 0) return [];
  const ai = getClient(params.apiKey);

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  const questionBlocks = params.items.map((item) => {
    const opts = item.options
      .map((o) => `  (${o.key}) ${o.text}`)
      .join("\n");
    return [
      `questionId: ${item.questionId}`,
      `Q${item.questionNumber} [${item.section} - ${item.topic}]`,
      `Question: ${item.text}`,
      opts ? `Options:\n${opts}` : "",
      `Correct Answer: ${item.correctAnswer}`,
      item.userAnswer
        ? `Student's Wrong Answer: ${item.userAnswer}`
        : `Student Status: Unanswered / Skipped`,
    ]
      .filter(Boolean)
      .join("\n");
  });

  for (const item of params.items) {
    if (item.imageUrl && item.imageUrl.startsWith("data:image/")) {
      const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(
        item.imageUrl
      );
      if (match) {
        parts.push({ text: `Diagram for Q${item.questionNumber} (${item.questionId}):` });
        parts.push({
          inlineData: {
            mimeType: match[1],
            data: match[2],
          },
        });
      }
    }
  }

  parts.push({
    text: `Generate clear, exam-ready explanations for these missed/unanswered ${params.examName} questions.

For EACH item, return:
- "questionId": exact matching ID
- "shortExplanation": 1-2 crisp sentences stating the core takeaway/rule (Markdown + $...$ LaTeX).
- "detailedExplanation": Full Markdown + LaTeX ($...$ inline, $$...$$ display) structured with:
  1. **Key Formula / Concept:** exact formulas, identities, or grammar/factual rule
  2. **Step-by-Step Solution:** numbered algebraic/logical steps arriving at the correct answer
  3. **Common Trap / Quick Tip:** why the wrong option is a trap (or fast shortcut to solve in exam time).

Questions:
${questionBlocks.join("\n\n---\n\n")}`,
  });

  const response = await ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: [{ role: "user", parts }],
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: EXPLAIN_BATCH_SCHEMA,
      temperature: 0.2,
      maxOutputTokens: 65536,
    },
  });

  const rawJson = response.text;
  if (!rawJson) {
    throw new Error("Gemini returned an empty explanation response.");
  }

  const parsed = z
    .object({
      explanations: z.array(
        z.object({
          questionId: z.string(),
          shortExplanation: z.string(),
          detailedExplanation: z.string(),
        })
      ),
    })
    .parse(JSON.parse(rawJson));

  return parsed.explanations;
}

