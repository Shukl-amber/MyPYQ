import { createHash } from "node:crypto";
import type { QuestionOption } from "@/db/schema";

/**
 * Separates an embedded "**Passage / Directions:**\n\n> ...\n\n---\n\n<stem>"
 * header (created by earlier imports) from the actual question stem.
 */
export function splitPassageAndStem(fullText: string): {
  passageText: string | null;
  stemText: string;
} {
  const trimmed = fullText.trim();
  const markerMatch =
    /^\*\*Passage\s*\/\s*Directions:\*\*\s*\n+([\s\S]+?)\n+---\n+([\s\S]+)$/i.exec(
      trimmed
    );
  if (markerMatch) {
    const rawPassage = markerMatch[1]
      .split(/\r?\n/)
      .map((line) => line.replace(/^>\s?/, ""))
      .join("\n")
      .trim();
    const stemText = markerMatch[2].trim();
    if (rawPassage && stemText) {
      return { passageText: rawPassage, stemText };
    }
  }
  return { passageText: null, stemText: trimmed };
}

export function normalizeTextForHash(input: string): string {
  return input
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[`*_~]/g, "")
    .trim();
}

export function computeGroupHash(examId: string, passageText: string): string {
  const norm = normalizeTextForHash(passageText);
  return createHash("sha256").update(`grp:${examId}:${norm}`).digest("hex");
}

export function computeQuestionHash(params: {
  examId: string;
  stemText: string;
  options: QuestionOption[];
  hasDiagram?: boolean;
  imageUrl?: string | null;
}): string {
  const normStem = normalizeTextForHash(params.stemText);
  const normOpts = params.options
    .map((o) => normalizeTextForHash(o.text))
    .filter(Boolean)
    .join("|");

  // If options are purely visual ("see figure (a)"), include an image hash prefix
  // so distinct visual puzzles don't collide on generic stems!
  const imgTag =
    params.hasDiagram && params.imageUrl
      ? createHash("sha256").update(params.imageUrl).digest("hex").slice(0, 16)
      : "";

  return createHash("sha256")
    .update(`q:${params.examId}:${normStem}::${normOpts}::${imgTag}`)
    .digest("hex");
}
