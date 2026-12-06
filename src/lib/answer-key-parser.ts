/**
 * Parses common exam answer key text formats into a map of questionNumber -> option key (e.g. "A").
 * Supported formats:
 * - "1. A", "1) B", "1: C", "1 - D", "1 A", "Q1. (B)", "Q.12: C"
 * - Multi-entry lines: "1. A  2. C  3. D" or "1-A, 2-B, 3-C"
 * - JSON object: '{"1":"A","2":"B"}'
 */
export function parseAnswerKeyText(raw: string): Record<number, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};

  const result: Record<number, string> = {};

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        const num = Number.parseInt(k.replace(/\D/g, ""), 10);
        const ans = typeof v === "string" ? v.trim().toUpperCase() : "";
        if (Number.isFinite(num) && num > 0 && /^[A-E]$/.test(ans)) {
          result[num] = ans;
        }
      }
      if (Object.keys(result).length > 0) return result;
    } catch {
      // Fall through to regex parser
    }
  }

  // Match patterns like: Q.12) (B), 1. A, 2: C, 3 - D, 4\tA, 5 B
  const pattern =
    /(?:^|[\s,;|])(?:Q\.?\s*)?(\d{1,4})\s*(?:[.):\-–—|,\t]|\s)+\s*\(?([A-Ea-e])\)?(?=$|[\s,;|])/gm;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(trimmed)) !== null) {
    const qNum = Number.parseInt(match[1], 10);
    const ans = match[2].toUpperCase();
    if (Number.isFinite(qNum) && qNum > 0 && /^[A-E]$/.test(ans)) {
      result[qNum] = ans;
    }
  }

  return result;
}
