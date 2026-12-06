import "server-only";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { ExamSectionConfig, QuestionType } from "@/db/schema";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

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

export const ExtractedPaperSchema = z.object({
  questions: z.array(ExtractedQuestionSchema),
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

export async function extractQuestionsWithGemini(params: {
  examName: string;
  sections: ExamSectionConfig[];
  defaultMarks: number;
  allowedTypes: QuestionType[];
  pdfBase64?: string;
  rawText?: string;
}): Promise<ExtractedQuestion[]> {
  const ai = getClient();
  const sectionNames = params.sections.map((s) => s.name);

  const systemInstruction = `You are an expert academic exam parser for competitive Indian exams (${params.examName}).
Extract EVERY question accurately from the provided exam paper into strict JSON.

Rules:
1. Preserve exact question numbers as integer "number".
2. Assign "section" to the closest matching section from: ${JSON.stringify(sectionNames)}. If none fits, use the section heading from the paper or "${sectionNames[0] ?? "General"}".
3. Infer a concise, accurate "topic" (e.g., "Algorithms", "Probability", "Reading Comprehension", "Number System", "Modern History") and optional "subtopic".
4. Format "text" and option "text" in clean Markdown, wrapping ALL mathematical formulas, symbols, fractions, exponents, matrices, and Greek letters in LaTeX ($...$ inline, $$...$$ display).
5. Normalize MCQ option keys to uppercase letters ("A", "B", "C", "D", or "E"). Strip redundant "(a)" or "A." prefixes from option text.
6. Set "type" to one of ${JSON.stringify(params.allowedTypes)} (prefer "MCQ" unless clearly MSQ or Numerical Answer Type).
7. Estimate realistic "expectedSeconds" (e.g. 60-180s depending on calculation complexity).
8. Set "marks" if explicitly indicated in the paper (e.g. 1 or 2 for GATE), otherwise null (defaults to ${params.defaultMarks}).
9. Set "uncertain": true and explain clearly in "uncertaintyReason" whenever:
   - a diagram, figure, table, or equation is blurry, missing, or cannot be faithfully transcribed in Markdown/LaTeX;
   - an option is missing or cut off;
   - the question numbering is ambiguous;
   - you had to guess missing words or symbols.
10. Only populate "extractedAnswer" if the answer key is explicitly printed in the paper itself; otherwise null.`;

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
    text: params.rawText?.trim()
      ? `Extract all questions from the following ${params.examName} PYQ content:\n\n${params.rawText.trim()}`
      : `Extract all questions from the attached ${params.examName} PYQ PDF.`,
  });

  const response = await ai.models.generateContent({
    model: DEFAULT_MODEL,
    contents: [{ role: "user", parts }],
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      responseJsonSchema: EXTRACTION_JSON_SCHEMA,
      temperature: 0.1,
    },
  });

  const rawJson = response.text;
  if (!rawJson) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsed = ExtractedPaperSchema.parse(JSON.parse(rawJson));
  return parsed.questions;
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
