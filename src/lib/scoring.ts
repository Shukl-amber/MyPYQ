import type {
  ExamSectionConfig,
  StoredAnswer,
  StoredUserResponse,
} from "@/db/schema";

export function resolveQuestionMarking(params: {
  questionMarks: number | null | undefined;
  questionNegativeMarks: number | null | undefined;
  sectionConfig?: ExamSectionConfig | null;
  examMarksPerCorrect: number;
  examNegativeMarking: number;
}): { marks: number; negativeMarks: number } {
  const marks =
    params.questionMarks ??
    params.sectionConfig?.marksPerCorrect ??
    params.examMarksPerCorrect;

  const negativeMarks =
    params.questionNegativeMarks ??
    params.sectionConfig?.negativeMarking ??
    params.examNegativeMarking;

  return {
    marks: Number.isFinite(marks) ? marks : 1,
    negativeMarks: Number.isFinite(negativeMarks) ? Math.max(0, negativeMarks) : 0,
  };
}

export function isResponseAttempted(
  response: StoredUserResponse | null | undefined
): boolean {
  if (!response) return false;
  if (response.type === "MCQ") return response.value.trim().length > 0;
  if (response.type === "MSQ") return response.values.length > 0;
  if (response.type === "NAT") return Number.isFinite(response.value);
  return false;
}

export function evaluateAnswer(params: {
  correctAnswer: StoredAnswer;
  selectedOption: StoredUserResponse | null | undefined;
  marks: number;
  negativeMarks: number;
}): { attempted: boolean; isCorrect: boolean | null; marksAwarded: number } {
  const { correctAnswer, selectedOption, marks, negativeMarks } = params;

  if (!isResponseAttempted(selectedOption) || !selectedOption) {
    return { attempted: false, isCorrect: null, marksAwarded: 0 };
  }

  let isCorrect = false;

  if (correctAnswer.type === "MCQ" && selectedOption.type === "MCQ") {
    isCorrect =
      correctAnswer.value.trim().toUpperCase() ===
      selectedOption.value.trim().toUpperCase();
  } else if (correctAnswer.type === "MSQ" && selectedOption.type === "MSQ") {
    const expected = [...new Set(correctAnswer.values.map((v) => v.toUpperCase()))].sort();
    const actual = [...new Set(selectedOption.values.map((v) => v.toUpperCase()))].sort();
    isCorrect =
      expected.length === actual.length &&
      expected.every((val, idx) => val === actual[idx]);
  } else if (correctAnswer.type === "NAT" && selectedOption.type === "NAT") {
    const val = selectedOption.value;
    if (
      typeof correctAnswer.min === "number" &&
      typeof correctAnswer.max === "number"
    ) {
      isCorrect = val >= correctAnswer.min && val <= correctAnswer.max;
    } else if (typeof correctAnswer.exact === "number") {
      isCorrect = Math.abs(val - correctAnswer.exact) < 1e-4;
    }
  }

  return {
    attempted: true,
    isCorrect,
    marksAwarded: isCorrect ? marks : -Math.abs(negativeMarks),
  };
}

export function formatStoredAnswer(
  answer: StoredAnswer | StoredUserResponse | null | undefined
): string {
  if (!answer) return "—";
  if (answer.type === "MCQ") return answer.value || "—";
  if (answer.type === "MSQ") {
    return answer.values.length > 0 ? answer.values.join(", ") : "—";
  }
  if ("value" in answer) return String(answer.value);
  if (typeof answer.min === "number" && typeof answer.max === "number") {
    return `${answer.min} to ${answer.max}`;
  }
  if (typeof answer.exact === "number") return String(answer.exact);
  return "—";
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
