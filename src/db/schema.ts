import {
  pgTable,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export type UserRole = "admin" | "member";
export type QuestionType = "MCQ" | "MSQ" | "NAT";
export type PaperSource = "real" | "generated";
export type PaperType = "real_pyq" | "bank_assembled" | "ai_generated";
export type PaperStatus = "draft" | "published";
export type AttemptStatus = "in_progress" | "submitted" | "timed_out";
export type ConfidenceLevel = "low" | "medium" | "high";

export interface ExamSectionConfig {
  name: string;
  questionCount: number;
  timeLimitMinutes: number | null;
  lockedInOrder: boolean;
  marksPerCorrect?: number | null;
  negativeMarking?: number | null;
}

export interface QuestionOption {
  key: string;
  text: string;
}

/**
 * Polymorphic answer representation so MCQ, MSQ, and NAT share one schema
 * without migrations when MSQ/NAT UI is enabled later:
 * - MCQ: { type: "MCQ", value: "A" }
 * - MSQ: { type: "MSQ", values: ["A", "C"] }
 * - NAT: { type: "NAT", exact?: number, min?: number, max?: number }
 */
export type StoredAnswer =
  | { type: "MCQ"; value: string }
  | { type: "MSQ"; values: string[] }
  | { type: "NAT"; exact?: number; min?: number; max?: number };

export type StoredUserResponse =
  | { type: "MCQ"; value: string }
  | { type: "MSQ"; values: string[] }
  | { type: "NAT"; value: number };

export const users = pgTable(
  "users",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text("name"),
    email: text("email").notNull().unique(),
    image: text("image"),
    role: text("role").$type<UserRole>().notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)]
);

export const allowedEmails = pgTable(
  "allowed_emails",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    email: text("email").notNull().unique(),
    role: text("role").$type<UserRole>().notNull().default("member"),
    dailyAiLimit: integer("daily_ai_limit").notNull().default(20),
    notes: text("notes"),
    addedBy: text("added_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("allowed_emails_email_idx").on(t.email)]
);

export const exams = pgTable(
  "exams",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    totalDurationMinutes: integer("total_duration_minutes").notNull(),
    sections: jsonb("sections").$type<ExamSectionConfig[]>().notNull(),
    marksPerCorrect: real("marks_per_correct").notNull().default(1),
    negativeMarking: real("negative_marking").notNull().default(0),
    allowedQuestionTypes: jsonb("allowed_question_types")
      .$type<QuestionType[]>()
      .notNull()
      .default(["MCQ"]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("exams_slug_idx").on(t.slug)]
);

export const papers = pgTable(
  "papers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    examId: text("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    year: integer("year"),
    source: text("source").$type<PaperSource>().notNull().default("real"),
    paperType: text("paper_type")
      .$type<PaperType>()
      .notNull()
      .default("real_pyq"),
    assemblyConfig: jsonb("assembly_config").$type<Record<string, unknown> | null>(),
    status: text("status").$type<PaperStatus>().notNull().default("published"),
    totalQuestions: integer("total_questions").notNull().default(0),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("papers_exam_id_idx").on(t.examId)]
);

export const questionGroups = pgTable(
  "question_groups",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    examId: text("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    topic: text("topic").notNull().default("General"),
    title: text("title"),
    passageText: text("passage_text").notNull(),
    imageUrl: text("image_url"),
    source: text("source").$type<PaperSource>().notNull().default("real"),
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("question_groups_exam_hash_idx").on(t.examId, t.contentHash),
    index("question_groups_exam_id_idx").on(t.examId),
  ]
);

export const bankQuestions = pgTable(
  "bank_questions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    examId: text("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    groupId: text("group_id").references(() => questionGroups.id, {
      onDelete: "set null",
    }),
    orderInGroup: integer("order_in_group"),
    section: text("section").notNull(),
    topic: text("topic").notNull().default("General"),
    subtopic: text("subtopic"),
    text: text("text").notNull(),
    imageUrl: text("image_url"),
    hasDiagram: boolean("has_diagram").notNull().default(false),
    options: jsonb("options").$type<QuestionOption[]>().notNull().default([]),
    correctAnswer: jsonb("correct_answer").$type<StoredAnswer>().notNull(),
    marks: real("marks").notNull().default(1),
    negativeMarks: real("negative_marks"),
    expectedSeconds: integer("expected_seconds").notNull().default(90),
    type: text("type").$type<QuestionType>().notNull().default("MCQ"),
    source: text("source").$type<PaperSource>().notNull().default("real"),
    contentHash: text("content_hash").notNull(),
    cachedExplanation: text("cached_explanation"),
    cachedDetailedExplanation: text("cached_detailed_explanation"),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("bank_questions_exam_hash_idx").on(t.examId, t.contentHash),
    index("bank_questions_exam_section_topic_idx").on(
      t.examId,
      t.section,
      t.topic
    ),
    index("bank_questions_group_id_idx").on(t.groupId),
  ]
);

export const questions = pgTable(
  "questions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    paperId: text("paper_id")
      .notNull()
      .references(() => papers.id, { onDelete: "cascade" }),
    bankQuestionId: text("bank_question_id").references(
      () => bankQuestions.id,
      { onDelete: "set null" }
    ),
    groupId: text("group_id").references(() => questionGroups.id, {
      onDelete: "set null",
    }),
    orderInGroup: integer("order_in_group"),
    passageText: text("passage_text"),
    questionNumber: integer("question_number").notNull(),
    section: text("section").notNull(),
    topic: text("topic").notNull().default("General"),
    subtopic: text("subtopic"),
    text: text("text").notNull(),
    imageUrl: text("image_url"),
    hasDiagram: boolean("has_diagram").notNull().default(false),
    options: jsonb("options").$type<QuestionOption[]>().notNull().default([]),
    correctAnswer: jsonb("correct_answer").$type<StoredAnswer>().notNull(),
    marks: real("marks").notNull().default(1),
    negativeMarks: real("negative_marks"),
    expectedSeconds: integer("expected_seconds").notNull().default(90),
    type: text("type").$type<QuestionType>().notNull().default("MCQ"),
    cachedExplanation: text("cached_explanation"),
    cachedDetailedExplanation: text("cached_detailed_explanation"),
    uncertain: boolean("uncertain").notNull().default(false),
    uncertaintyReason: text("uncertainty_reason"),
    sourceType: text("source_type")
      .$type<PaperSource>()
      .notNull()
      .default("real"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("questions_paper_id_idx").on(t.paperId),
    index("questions_topic_idx").on(t.topic),
  ]
);

export const attempts = pgTable(
  "attempts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    paperId: text("paper_id")
      .notNull()
      .references(() => papers.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    configuredDurationSeconds: integer("configured_duration_seconds").notNull(),
    activeSectionIndex: integer("active_section_index").notNull().default(0),
    sectionElapsedSeconds: jsonb("section_elapsed_seconds")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    status: text("status")
      .$type<AttemptStatus>()
      .notNull()
      .default("in_progress"),
    score: real("score"),
    maxScore: real("max_score"),
    correctCount: integer("correct_count").notNull().default(0),
    wrongCount: integer("wrong_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    totalTimeSeconds: integer("total_time_seconds").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("attempts_user_id_idx").on(t.userId),
    index("attempts_paper_id_idx").on(t.paperId),
  ]
);

export const attemptAnswers = pgTable(
  "attempt_answers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    attemptId: text("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    selectedOption: jsonb("selected_option").$type<StoredUserResponse | null>(),
    secondsSpent: integer("seconds_spent").notNull().default(0),
    visits: integer("visits").notNull().default(0),
    markedForReview: boolean("marked_for_review").notNull().default(false),
    guessedFlag: boolean("guessed_flag").notNull().default(false),
    confidence: text("confidence").$type<ConfidenceLevel | null>(),
    isCorrect: boolean("is_correct"),
    marksAwarded: real("marks_awarded"),
    reasonTag: text("reason_tag"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("attempt_answers_attempt_question_idx").on(
      t.attemptId,
      t.questionId
    ),
    index("attempt_answers_attempt_id_idx").on(t.attemptId),
  ]
);

export const aiUsageLogs = pgTable(
  "ai_usage_logs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    usageDate: text("usage_date").notNull(),
    count: integer("count").notNull().default(0),
    lastAction: text("last_action"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("ai_usage_user_date_idx").on(t.userId, t.usageDate)]
);

export const aiCache = pgTable("ai_cache", {
  key: text("key").primaryKey(),
  action: text("action").notNull(),
  responseJson: jsonb("response_json").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const userAiKeys = pgTable(
  "user_ai_keys",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    encryptedKey: text("encrypted_key").notNull(),
    maskedKey: text("masked_key").notNull(),
    isActive: boolean("is_active").notNull().default(false),
    isEnabled: boolean("is_enabled").notNull().default(true),
    lastError: text("last_error"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("user_ai_keys_user_id_idx").on(t.userId)]
);

// Relations
export const examsRelations = relations(exams, ({ many }) => ({
  papers: many(papers),
}));

export const papersRelations = relations(papers, ({ one, many }) => ({
  exam: one(exams, {
    fields: [papers.examId],
    references: [exams.id],
  }),
  questions: many(questions),
  attempts: many(attempts),
}));

export const questionsRelations = relations(questions, ({ one, many }) => ({
  paper: one(papers, {
    fields: [questions.paperId],
    references: [papers.id],
  }),
  attemptAnswers: many(attemptAnswers),
}));

export const attemptsRelations = relations(attempts, ({ one, many }) => ({
  user: one(users, {
    fields: [attempts.userId],
    references: [users.id],
  }),
  paper: one(papers, {
    fields: [attempts.paperId],
    references: [papers.id],
  }),
  answers: many(attemptAnswers),
}));

export const attemptAnswersRelations = relations(attemptAnswers, ({ one }) => ({
  attempt: one(attempts, {
    fields: [attemptAnswers.attemptId],
    references: [attempts.id],
  }),
  question: one(questions, {
    fields: [attemptAnswers.questionId],
    references: [questions.id],
  }),
}));
