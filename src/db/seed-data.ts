import type { ExamSectionConfig, QuestionType } from "./schema";

export interface SeedExamProfile {
  slug: string;
  name: string;
  description: string;
  totalDurationMinutes: number;
  marksPerCorrect: number;
  negativeMarking: number;
  allowedQuestionTypes: QuestionType[];
  sections: ExamSectionConfig[];
}

export const DEFAULT_EXAM_PROFILES: SeedExamProfile[] = [
  {
    slug: "gate",
    name: "GATE",
    description:
      "Starter profile (verify against your subject's official GATE notice). Supports 1-mark and 2-mark questions; edit per-question marks/negative marks as needed.",
    totalDurationMinutes: 180,
    marksPerCorrect: 1,
    negativeMarking: 0.33,
    allowedQuestionTypes: ["MCQ", "MSQ", "NAT"],
    sections: [
      {
        name: "General Aptitude",
        questionCount: 10,
        timeLimitMinutes: null,
        lockedInOrder: false,
        marksPerCorrect: 1,
        negativeMarking: 0.33,
      },
      {
        name: "Core Subject",
        questionCount: 55,
        timeLimitMinutes: null,
        lockedInOrder: false,
        marksPerCorrect: 2,
        negativeMarking: 0.67,
      },
    ],
  },
  {
    slug: "cat",
    name: "CAT",
    description:
      "Starter profile (verify against official IIM CAT notice). 3 sections, 40 minutes each, strictly locked in order.",
    totalDurationMinutes: 120,
    marksPerCorrect: 3,
    negativeMarking: 1,
    allowedQuestionTypes: ["MCQ", "NAT"],
    sections: [
      {
        name: "VARC",
        questionCount: 24,
        timeLimitMinutes: 40,
        lockedInOrder: true,
      },
      {
        name: "DILR",
        questionCount: 22,
        timeLimitMinutes: 40,
        lockedInOrder: true,
      },
      {
        name: "QA",
        questionCount: 22,
        timeLimitMinutes: 40,
        lockedInOrder: true,
      },
    ],
  },
  {
    slug: "cds",
    name: "CDS",
    description:
      "Starter profile for UPSC CDS (verify IMA/INA/AFA vs OTA paper structure & marks per official UPSC notice).",
    totalDurationMinutes: 360,
    marksPerCorrect: 1,
    negativeMarking: 0.33,
    allowedQuestionTypes: ["MCQ"],
    sections: [
      {
        name: "English",
        questionCount: 120,
        timeLimitMinutes: 120,
        lockedInOrder: true,
        marksPerCorrect: 0.83,
        negativeMarking: 0.28,
      },
      {
        name: "General Knowledge",
        questionCount: 120,
        timeLimitMinutes: 120,
        lockedInOrder: true,
        marksPerCorrect: 0.83,
        negativeMarking: 0.28,
      },
      {
        name: "Elementary Mathematics",
        questionCount: 100,
        timeLimitMinutes: 120,
        lockedInOrder: true,
        marksPerCorrect: 1,
        negativeMarking: 0.33,
      },
    ],
  },
  {
    slug: "afcat",
    name: "AFCAT",
    description:
      "Starter profile for IAF AFCAT (verify against official AFCAT notification). 100 MCQs, +3/-1 marking.",
    totalDurationMinutes: 120,
    marksPerCorrect: 3,
    negativeMarking: 1,
    allowedQuestionTypes: ["MCQ"],
    sections: [
      {
        name: "General Awareness",
        questionCount: 25,
        timeLimitMinutes: null,
        lockedInOrder: false,
      },
      {
        name: "Verbal Ability in English",
        questionCount: 30,
        timeLimitMinutes: null,
        lockedInOrder: false,
      },
      {
        name: "Numerical Ability",
        questionCount: 20,
        timeLimitMinutes: null,
        lockedInOrder: false,
      },
      {
        name: "Reasoning & Military Aptitude",
        questionCount: 25,
        timeLimitMinutes: null,
        lockedInOrder: false,
      },
    ],
  },
];
