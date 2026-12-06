import "server-only";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { ExamSectionConfig, QuestionType } from "@/db/schema";
import { splitPdfIntoChunks } from "@/lib/pdf-chunker";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it to your environment variables."
    );
  }
  return new GoogleGenAI({ apiKey });
}

export const ExtractedQuestionSchema = z.object({
  number: z.number().int().positive(),
  section: z.string().min(1),
  topic: z.string().min(1).default("General"),
  subtopic: z.string().nullable().optional().default(null),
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
  uncertain: z.boolean().default(false),
  uncertaintyReason: z.string().nullable().optional().default(null),
});

export const ExtractedChunkSchema = z.object({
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

export type ExtractedQuestion = z.infer<typeof ExtractedQuestionSchema>;

const EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          number: { type: "integer" },
          section: { type: "string" },
          topic: { type: "string" },
          subtopic: { type: "string", nullable: true },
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

  return `You are an expert academic exam parser for competitive Indian exams (${params.examName}).
Extract EVERY question visible in the provided content into strict JSON.

CRITICAL COMPLETENESS RULES:
1. Read ALL columns (left, middle, right) top-to-bottom on EVERY page provided.
2. Extract EVERY numbered question across ALL sections (English / Verbal Ability, Reading Comprehension, General Awareness / GK / GAT, Numerical Ability, Reasoning, Core Subject, etc.). NEVER skip a section, skip earlier questions, or summarize.
3. Preserve exact question numbers as integer "number" in ascending order.
4. Assign "section" to the closest matching section from: ${JSON.stringify(sectionNames)}. Track section headings as they change across pages. If none fits, use the section heading from the paper or "${sectionNames[0] ?? "General"}".
5. For Reading Comprehension, Cloze Passage, or "Directions (X-Y)" groups, include the passage/directions context in the question "text" of each question in that group so every question is self-contained.
6. If the pages contain an "Answer Key and Solutions" or "Explanations" section, DO NOT emit solution explanations as new questions in "questions". Instead, record each question number and its answer option letter (A/B/C/D/E) in "answerKeyEntries".
7. Infer a concise, accurate "topic" (e.g., "Idioms & Phrases", "Reading Comprehension", "Indian History", "Current Affairs", "Compound Interest", "Venn Diagrams") and optional "subtopic".
8. Format "text" and option "text" in clean Markdown, wrapping mathematical formulas, symbols, fractions, exponents, and Greek letters in LaTeX ($...$ inline, $$...$$ display).
9. Normalize MCQ option keys to uppercase letters ("A", "B", "C", "D", or "E"). Strip redundant "(a)" or "A." prefixes from option text.
10. Set "type" to one of ${JSON.stringify(params.allowedTypes)} (prefer "MCQ" unless clearly MSQ or Numerical Answer Type).
11. Estimate realistic "expectedSeconds" (e.g. 45-180s).
12. Set "marks" if explicitly indicated in the paper (e.g. 1 or 2 for GATE), otherwise null (defaults to ${params.defaultMarks}).
13. Set "uncertain": true and explain clearly in "uncertaintyReason" whenever:
    - a diagram, Venn diagram, embedded figure, water/mirror image, or figure-based option cannot be faithfully represented in text/LaTeX (still extract the question stem and note the figure issue);
    - an equation is blurry, cut off at a page boundary, or an option is missing;
    - you had to guess missing words or symbols.`;
}

function scoreQuestionCompleteness(q: ExtractedQuestion): number {
  const nonEmptyOpts = q.options.filter((o) => o.text.trim().length > 0).length;
  return (
    nonEmptyOpts * 10 +
    Math.min(q.text.length, 300) / 10 +
    (q.uncertain ? 0 : 25) +
    (q.extractedAnswer ? 5 : 0)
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
  const overlap = 1200;
  while (pos < rawText.length) {
    const end = Math.min(rawText.length, pos + maxChars);
    chunks.push(rawText.slice(pos, end));
    if (end >= rawText.length) break;
    pos = Math.max(pos + 1, end - overlap);
  }
  return chunks;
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
      ? `Extract EVERY question (across all sections and columns) from this ${params.examName} PYQ segment (${params.chunkLabel}):\n\n${params.textChunk}`
      : `Extract EVERY question (across all sections and columns) from this ${params.examName} PYQ PDF segment (${params.chunkLabel}). If these pages contain an Answer Key & Solutions section, put those answers in answerKeyEntries instead of duplicating questions.`,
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
  rawText?: string;
}): Promise<{
  questions: ExtractedQuestion[];
  embeddedAnswers: Record<number, string>;
}> {
  const ai = getClient();
  const systemInstruction = buildExtractionSystemInstruction(params);

  let chunkResults: Array<z.infer<typeof ExtractedChunkSchema>> = [];

  if (params.pdfBuffer) {
    const { chunks } = await splitPdfIntoChunks(params.pdfBuffer, 2, 1);
    chunkResults = await mapWithConcurrency(chunks, 4, (chunk) =>
      extractSingleChunk({
        ai,
        systemInstruction,
        examName: params.examName,
        pdfBase64: chunk.base64,
        chunkLabel: `pages ${chunk.startPage}-${chunk.endPage}`,
      })
    );
  } else if (params.rawText?.trim()) {
    const textChunks = chunkText(params.rawText.trim());
    chunkResults = await mapWithConcurrency(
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
  }

  const embeddedAnswers: Record<number, string> = {};
  const mergedByNumber = new Map<number, ExtractedQuestion>();

  for (const res of chunkResults) {
    for (const ak of res.answerKeyEntries) {
      const clean = ak.answer.trim().toUpperCase();
      if (/^[A-E]$/.test(clean) && !embeddedAnswers[ak.number]) {
        embeddedAnswers[ak.number] = clean;
      }
    }

    for (const q of res.questions) {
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
  pdfBase64: string
): Promise<Record<number, string>> {
  const ai = getClient();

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
