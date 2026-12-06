import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { parseAnswerKeyText } from "../answer-key-parser";
import {
  buildMissedHtmlExport,
  buildMissedJsonExport,
} from "../attempt-export";
import {
  computeGroupHash,
  computeQuestionHash,
  splitPassageAndStem,
} from "../bank-hash";
import { decryptSecret, encryptSecret, maskApiKey } from "../crypto";
import { parsePageRange, splitPdfPages } from "../pdf-chunker";
import {
  evaluateAnswer,
  formatDuration,
  formatStoredAnswer,
  resolveQuestionMarking,
} from "../scoring";
import {
  AllowedEmailInputSchema,
  ExamProfileInputSchema,
} from "../validators";

test("parseAnswerKeyText parses standard numbered, Q-prefixed, multi-column, and JSON formats", () => {
  const mixed = `
    1. A   2. b   3) C
    Q4: (D)
    Q.5 - a
    6\tB
    7, c
  `;
  assert.deepEqual(parseAnswerKeyText(mixed), {
    1: "A",
    2: "B",
    3: "C",
    4: "D",
    5: "A",
    6: "B",
    7: "C",
  });

  const json = '{"10": "d", "11": "A"}';
  assert.deepEqual(parseAnswerKeyText(json), {
    10: "D",
    11: "A",
  });
});

test("evaluateAnswer handles MCQ correct, wrong with negative marking, and skipped", () => {
  const correct = evaluateAnswer({
    correctAnswer: { type: "MCQ", value: "B" },
    selectedOption: { type: "MCQ", value: "b" },
    marks: 3,
    negativeMarks: 1,
  });
  assert.deepEqual(correct, {
    attempted: true,
    isCorrect: true,
    marksAwarded: 3,
  });

  const wrong = evaluateAnswer({
    correctAnswer: { type: "MCQ", value: "B" },
    selectedOption: { type: "MCQ", value: "C" },
    marks: 3,
    negativeMarks: 1,
  });
  assert.deepEqual(wrong, {
    attempted: true,
    isCorrect: false,
    marksAwarded: -1,
  });

  const skipped = evaluateAnswer({
    correctAnswer: { type: "MCQ", value: "B" },
    selectedOption: null,
    marks: 3,
    negativeMarks: 1,
  });
  assert.deepEqual(skipped, {
    attempted: false,
    isCorrect: null,
    marksAwarded: 0,
  });
});

test("evaluateAnswer supports MSQ and NAT ranges cleanly", () => {
  const msqOk = evaluateAnswer({
    correctAnswer: { type: "MSQ", values: ["A", "C"] },
    selectedOption: { type: "MSQ", values: ["C", "A"] },
    marks: 2,
    negativeMarks: 0,
  });
  assert.equal(msqOk.isCorrect, true);
  assert.equal(msqOk.marksAwarded, 2);

  const natOk = evaluateAnswer({
    correctAnswer: { type: "NAT", min: 4.9, max: 5.1 },
    selectedOption: { type: "NAT", value: 5.05 },
    marks: 2,
    negativeMarks: 0,
  });
  assert.equal(natOk.isCorrect, true);
});

test("resolveQuestionMarking applies precedence: question -> section -> exam", () => {
  const fromSection = resolveQuestionMarking({
    questionMarks: null,
    questionNegativeMarks: null,
    sectionConfig: {
      name: "Core",
      questionCount: 55,
      timeLimitMinutes: null,
      lockedInOrder: false,
      marksPerCorrect: 2,
      negativeMarking: 0.67,
    },
    examMarksPerCorrect: 1,
    examNegativeMarking: 0.33,
  });
  assert.deepEqual(fromSection, { marks: 2, negativeMarks: 0.67 });

  const fromQuestion = resolveQuestionMarking({
    questionMarks: 4,
    questionNegativeMarks: 1,
    sectionConfig: {
      name: "Core",
      questionCount: 55,
      timeLimitMinutes: null,
      lockedInOrder: false,
      marksPerCorrect: 2,
      negativeMarking: 0.67,
    },
    examMarksPerCorrect: 1,
    examNegativeMarking: 0.33,
  });
  assert.deepEqual(fromQuestion, { marks: 4, negativeMarks: 1 });
});

test("formatting helpers and Zod validators work as expected", () => {
  assert.equal(formatDuration(65), "01:05");
  assert.equal(formatDuration(3661), "1:01:01");
  assert.equal(formatStoredAnswer({ type: "MCQ", value: "A" }), "A");
  assert.equal(formatStoredAnswer(null), "—");

  const validExam = ExamProfileInputSchema.safeParse({
    name: "GATE CS",
    totalDurationMinutes: 180,
    marksPerCorrect: 1,
    negativeMarking: 0.33,
    allowedQuestionTypes: ["MCQ", "MSQ", "NAT"],
    sections: [
      {
        name: "GA",
        questionCount: 10,
        timeLimitMinutes: null,
        lockedInOrder: false,
      },
    ],
  });
  assert.equal(validExam.success, true);

  const validEmail = AllowedEmailInputSchema.safeParse({
    email: "  Friend@Gmail.com ",
    role: "member",
    dailyAiLimit: 20,
  });
  assert.equal(validEmail.success, true);
  if (validEmail.success) {
    assert.equal(validEmail.data.email, "friend@gmail.com");
  }
});

test("parsePageRange parses ranges, single pages, and defaults cleanly", () => {
  assert.deepEqual(parsePageRange("", 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(parsePageRange("1-3, 5, 2", 10), [1, 2, 3, 5]);
  assert.deepEqual(parsePageRange("4-1", 6), [1, 2, 3, 4]);
  assert.deepEqual(parsePageRange("99", 4), [1, 2, 3, 4]);
});

test("splitPdfPages chunks selected pages without overlap", async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 10; i++) doc.addPage();
  const buf = Buffer.from(await doc.save());

  const { totalPages, selectedPages, chunks } = await splitPdfPages(buf, {
    pagesPerChunk: 2,
    pageRange: "1-6",
  });

  assert.equal(totalPages, 10);
  assert.deepEqual(selectedPages, [1, 2, 3, 4, 5, 6]);
  assert.equal(chunks.length, 3);
  assert.deepEqual(
    chunks.map((c) => c.pageNumbers),
    [
      [1, 2],
      [3, 4],
      [5, 6],
    ]
  );
});

test("encryptSecret, decryptSecret, and maskApiKey round-trip securely", () => {
  const sampleKey = "AIzaSyDemoKey1234567890AbCdEfGhIj";
  const encrypted = encryptSecret(sampleKey);
  assert.notEqual(encrypted, sampleKey);
  assert.equal(encrypted.split(":").length, 3);
  assert.equal(decryptSecret(encrypted), sampleKey);
  assert.equal(maskApiKey(sampleKey), "AIza••••GhIj");
});

test("buildMissedJsonExport and buildMissedHtmlExport include only wrong & unanswered with KaTeX formulas", () => {
  const meta = {
    attemptId: "att-1",
    examName: "AFCAT",
    paperTitle: "AFCAT 2025",
    status: "submitted",
    score: 2,
    maxScore: 9,
    accuracyPct: 50,
    totalTimeSeconds: 180,
    correctCount: 1,
    wrongCount: 1,
    skippedCount: 1,
  };
  const items = [
    {
      id: "q1",
      questionNumber: 1,
      section: "English",
      topic: "Synonyms",
      text: "Right answer",
      imageUrl: null,
      options: [{ key: "A", text: "Yes" }],
      correctAnswer: { type: "MCQ" as const, value: "A" },
      selectedOption: { type: "MCQ" as const, value: "A" },
      isCorrect: true,
      marksAwarded: 3,
      secondsSpent: 20,
    },
    {
      id: "q2",
      questionNumber: 2,
      section: "Numerical",
      topic: "Interest",
      text: "Find $CI$ when $P = 6000$",
      imageUrl: null,
      options: [{ key: "A", text: "6150" }, { key: "B", text: "6000" }],
      correctAnswer: { type: "MCQ" as const, value: "A" },
      selectedOption: { type: "MCQ" as const, value: "B" },
      isCorrect: false,
      marksAwarded: -1,
      secondsSpent: 65,
      detailedExplanation: "Use $$CI = P\\left(1+\\frac{r}{100}\\right)^t - P$$",
    },
    {
      id: "q3",
      questionNumber: 3,
      section: "English",
      topic: "RC",
      text: "**Passage / Directions:**\n\n> Full passage text here.",
      imageUrl: null,
      options: [{ key: "A", text: "Opt A" }],
      correctAnswer: { type: "MCQ" as const, value: "A" },
      selectedOption: null,
      isCorrect: null,
      marksAwarded: 0,
      secondsSpent: 15,
    },
  ];

  const json = JSON.parse(buildMissedJsonExport(meta, items));
  assert.equal(json.missedCount, 2);
  assert.deepEqual(
    json.questions.map((q: { questionNumber: number }) => q.questionNumber),
    [2, 3]
  );
  assert.equal(json.questions[0].status, "wrong");
  assert.equal(json.questions[1].status, "unanswered");

  const html = buildMissedHtmlExport(meta, items);
  assert.equal(html.includes("Right answer"), false);
  assert.equal(html.includes("Q2"), true);
  assert.equal(html.includes("Full passage text here."), true);
  assert.equal(html.includes("katex"), true);
});

test("bank-hash splits embedded passages cleanly and produces stable deduplication hashes", () => {
  const combined = `**Passage / Directions:**\n\n> Zero evolved in India.\n> Brahmagupta formalized it.\n\n---\n\nWho formalized zero?`;
  const split = splitPassageAndStem(combined);
  assert.equal(
    split.passageText,
    "Zero evolved in India.\nBrahmagupta formalized it."
  );
  assert.equal(split.stemText, "Who formalized zero?");

  const h1 = computeQuestionHash({
    examId: "ex-1",
    stemText: "Who formalized zero?",
    options: [
      { key: "A", text: "Brahmagupta" },
      { key: "B", text: "Euclid" },
    ],
  });
  const h2 = computeQuestionHash({
    examId: "ex-1",
    stemText: "  who   formalized zero? ",
    options: [
      { key: "A", text: "brahmagupta" },
      { key: "B", text: "Euclid " },
    ],
  });
  assert.equal(h1, h2);

  const g1 = computeGroupHash("ex-1", "Zero evolved in India.");
  const g2 = computeGroupHash("ex-1", "  zero   evolved in India. ");
  assert.equal(g1, g2);
});
