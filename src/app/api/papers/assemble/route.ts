import { NextResponse } from "next/server";
import { getApiUser } from "@/lib/session";
import { AssemblePaperInputSchema } from "@/lib/validators";
import { assemblePaperFromBank } from "@/lib/paper-assembler";

export async function POST(request: Request) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = AssemblePaperInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid assembly parameters" },
      { status: 400 }
    );
  }

  try {
    const result = await assemblePaperFromBank({
      userId: authResult.user.id,
      input: parsed.data,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to assemble paper from bank.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
