import { handleGenerate } from "@/features/ai/handler";

export const maxDuration = 60;

export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (Number(req.headers.get("content-length") ?? 0) > 20_000) return Response.json({ error: "bad_input" }, { status: 413, headers });
  let body: unknown = null;
  try { body = await req.json(); } catch { /* body kosong atau bukan JSON */ }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const out = await handleGenerate(
    { ip, code: req.headers.get("x-access-code"), body },
    { GEMINI_API_KEY: process.env.GEMINI_API_KEY, AI_ACCESS_CODE: process.env.AI_ACCESS_CODE, GEMINI_MODEL: process.env.GEMINI_MODEL, AI_RATE_LIMIT_PER_HOUR: process.env.AI_RATE_LIMIT_PER_HOUR },
  );
  return Response.json(out.json, { status: out.status, headers });
}
