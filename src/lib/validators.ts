import { z } from "zod";

export const QuestionTypeSchema = z.enum(["MCQ", "MSQ", "NAT"]);

export const ExamSectionSchema = z.object({
  name: z.string().trim().min(1, "Section name is required"),
  questionCount: z.number().int().min(1).max(500),
  timeLimitMinutes: z.number().int().min(1).max(600).nullable(),
  lockedInOrder: z.boolean().default(false),
  marksPerCorrect: z.number().min(0).max(100).nullable().optional(),
  negativeMarking: z.number().min(0).max(100).nullable().optional(),
});

export const ExamProfileInputSchema = z.object({
  name: z.string().trim().min(1, "Exam name is required").max(80),
  description: z.string().trim().max(500).nullable().optional(),
  totalDurationMinutes: z.number().int().min(1).max(720),
  marksPerCorrect: z.number().min(0).max(100),
  negativeMarking: z.number().min(0).max(100),
  allowedQuestionTypes: z
    .array(QuestionTypeSchema)
    .min(1, "Select at least one question type"),
  sections: z
    .array(ExamSectionSchema)
    .min(1, "Add at least one section"),
});

export const AllowedEmailInputSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email required"),
  role: z.enum(["admin", "member"]).default("member"),
  dailyAiLimit: z.number().int().min(0).max(1000).default(20),
  notes: z.string().trim().max(200).nullable().optional(),
});

export const StoredAnswerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("MCQ"), value: z.string().trim().min(1) }),
  z.object({
    type: z.literal("MSQ"),
    values: z.array(z.string().trim().min(1)).min(1),
  }),
  z.object({
    type: z.literal("NAT"),
    exact: z.number().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
  }),
]);

export const StoredUserResponseSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("MCQ"), value: z.string().trim().min(1) }),
  z.object({
    type: z.literal("MSQ"),
    values: z.array(z.string().trim().min(1)),
  }),
  z.object({ type: z.literal("NAT"), value: z.number() }),
]);

export const SaveQuestionInputSchema = z.object({
  id: z.string().optional(),
  bankQuestionId: z.string().nullable().optional(),
  groupId: z.string().nullable().optional(),
  orderInGroup: z.number().int().positive().nullable().optional(),
  passageText: z.string().nullable().optional(),
  questionNumber: z.number().int().positive(),
  section: z.string().trim().min(1),
  topic: z.string().trim().min(1).default("General"),
  subtopic: z.string().trim().nullable().optional(),
  text: z.string().trim().min(1, "Question text is required"),
  imageUrl: z.string().max(1_500_000).nullable().optional(),
  hasDiagram: z.boolean().default(false),
  options: z
    .array(
      z.object({
        key: z.string().trim().min(1),
        text: z.string(),
      })
    )
    .default([]),
  correctAnswer: StoredAnswerSchema,
  marks: z.number().min(0).max(100).default(1),
  negativeMarks: z.number().min(0).max(100).nullable().optional(),
  expectedSeconds: z.number().int().min(5).max(3600).default(90),
  type: QuestionTypeSchema.default("MCQ"),
  uncertain: z.boolean().default(false),
  uncertaintyReason: z.string().nullable().optional(),
});

export const SavePaperInputSchema = z.object({
  examId: z.string().min(1, "Exam profile is required"),
  title: z.string().trim().min(1, "Paper title is required").max(160),
  year: z.number().int().min(1980).max(2100).nullable().optional(),
  source: z.enum(["real", "generated"]).default("real"),
  status: z.enum(["draft", "published"]).default("published"),
  questions: z
    .array(SaveQuestionInputSchema)
    .min(1, "At least one question is required"),
});

export const AssemblePaperInputSchema = z.object({
  examId: z.string().min(1, "Exam profile is required"),
  title: z.string().trim().max(160).optional(),
  mode: z.enum(["blueprint", "custom"]).default("blueprint"),
  totalQuestions: z.number().int().min(1).max(300).optional(),
  sections: z.array(z.string().trim().min(1)).optional(),
  topics: z.array(z.string().trim().min(1)).optional(),
  source: z.enum(["both", "real", "generated"]).default("both"),
  difficulty: z.enum(["all", "fast", "medium", "hard"]).default("all"),
  includeDiagrams: z.boolean().default(true),
  excludeAttempted: z.boolean().default(true),
  allowFallbackRepeats: z.boolean().default(true),
});

export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
