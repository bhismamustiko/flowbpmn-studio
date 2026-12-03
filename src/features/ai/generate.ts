import { validateBpmnXml, type IssueCode, type ValidationIssue } from "@/features/bpmn/validator";
import { processToBpmn } from "./bpmn";
import { GenerateError } from "./errors";
import type { ModelCaller } from "./gemini";
import { SYSTEM_PROMPT, userPrompt } from "./prompt";
import { parseAiProcess } from "./schema";

export interface GenerateResult { title: string; xml: string; stats: { elements: number; flows: number; actors: number }; issues: ValidationIssue[]; attempts: number }

const PLAIN: Partial<Record<IssueCode, string>> = {
  noStart: "no start event", noEnd: "no end event", startNoOutgoing: "start event has no outgoing flow", endNoIncoming: "end event has no incoming flow",
  noOutgoing: "element has no outgoing flow (dead end)", noIncoming: "element has no incoming flow", xorMissingCondition: "gateway branch has no condition and is not default",
  xorBadDefault: "default flow does not leave its gateway", conditionInvalid: "unreadable condition", brokenFlow: "flow refers to a missing element",
};

/** Mengambil objek JSON dari teks jawaban, termasuk bila dibungkus pagar kode markdown. */
export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(t); } catch {
    const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error("not json");
  }
}

/** Alur lengkap: minta AI → periksa → ubah ke BPMN → validasi. Sekali percobaan ulang dengan umpan balik jika gagal. */
export async function generateDiagram(description: string, callModel: ModelCaller, maxAttempts = 2): Promise<GenerateResult> {
  let problems: string[] | undefined;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const text = await callModel(SYSTEM_PROMPT, userPrompt(description, problems));
    let raw: unknown;
    try { raw = extractJson(text); } catch { problems = ["The answer was not valid JSON. Return only one JSON object."]; continue; }
    const parsed = parseAiProcess(raw);
    if (!parsed.ok) { problems = parsed.errors.slice(0, 8); continue; }

    const built = processToBpmn(parsed.value);
    const issues = await validateBpmnXml(built.xml);
    const errors = issues.filter((i) => i.level === "error");
    if (errors.length) { problems = errors.slice(0, 8).map((i) => `${PLAIN[i.code] ?? i.code}${i.name ? ` (${i.name})` : ""}`); continue; }
    return { title: parsed.value.title, xml: built.xml, stats: built.stats, issues, attempts: attempt };
  }
  throw new GenerateError("invalid_output", problems ?? []);
}
