import { createHash, timingSafeEqual } from "node:crypto";
import { GenerateError, HTTP_STATUS } from "./errors";
import { generateDiagram } from "./generate";
import { createGeminiCaller, type ModelCaller } from "./gemini";
import { MAX_DESCRIPTION, MIN_DESCRIPTION } from "./prompt";
import { createLimiter, type Limiter } from "./ratelimit";

export interface HandlerEnv { GEMINI_API_KEY?: string; AI_ACCESS_CODE?: string; GEMINI_MODEL?: string; AI_RATE_LIMIT_PER_HOUR?: string }
export interface HandlerDeps { callModel?: ModelCaller; limiter?: Limiter; failures?: Limiter }
export interface HandlerInput { ip: string; code: string | null; body: unknown }
export interface HandlerOutput { status: number; json: Record<string, unknown> }

const defaultFailures = createLimiter(5, 15 * 60_000);
const limiters = new Map<number, Limiter>();
const hourly = (n: number) => limiters.get(n) ?? limiters.set(n, createLimiter(n, 3600_000)).get(n)!;
const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
const reply = (status: number, json: Record<string, unknown>): HandlerOutput => ({ status, json });

/** Seluruh aturan pengaman endpoint AI. Dipisah dari Next.js agar bisa diuji. */
export async function handleGenerate(input: HandlerInput, env: HandlerEnv, deps: HandlerDeps = {}): Promise<HandlerOutput> {
  if (!env.GEMINI_API_KEY || !env.AI_ACCESS_CODE) return reply(503, { error: "not_configured" });

  const failures = deps.failures ?? defaultFailures;
  const blocked = failures.check(input.ip);
  if (!blocked.ok) return reply(429, { error: "rate_limited", retryAfterSec: blocked.retryAfterSec });
  if (!same(input.code ?? "", env.AI_ACCESS_CODE)) { failures.add(input.ip); return reply(401, { error: "bad_code" }); }

  const limiter = deps.limiter ?? hourly(Math.max(1, Number(env.AI_RATE_LIMIT_PER_HOUR) || 15));
  const rate = limiter.check(input.ip);
  if (!rate.ok) return reply(429, { error: "rate_limited", retryAfterSec: rate.retryAfterSec });

  const description = typeof (input.body as { description?: unknown } | null)?.description === "string" ? (input.body as { description: string }).description.trim() : "";
  if (description.length < MIN_DESCRIPTION || description.length > MAX_DESCRIPTION) return reply(400, { error: "bad_input" });

  limiter.add(input.ip);
  try {
    const caller = deps.callModel ?? createGeminiCaller({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined });
    const r = await generateDiagram(description, caller);
    return reply(200, { title: r.title, xml: r.xml, stats: r.stats, issues: r.issues, attempts: r.attempts });
  } catch (e) {
    if (e instanceof GenerateError) return reply(HTTP_STATUS[e.code], { error: e.code });
    return reply(500, { error: "unknown" });
  }
}
