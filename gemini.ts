import { GenerateError } from "./errors";

export type ModelCaller = (system: string, user: string) => Promise<string>;
export const DEFAULT_MODEL = "gemini-2.5-flash-lite";

interface Opts { apiKey: string; model?: string; fetchImpl?: typeof fetch; timeoutMs?: number }

/** Memanggil Gemini (generateContent) dari server. Kunci hanya dikirim lewat header dan tidak pernah dicatat atau dikembalikan. */
export function createGeminiCaller({ apiKey, model = DEFAULT_MODEL, fetchImpl = fetch, timeoutMs = 25_000 }: Opts): ModelCaller {
  return async (system, user) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 8192 },
        }),
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new GenerateError((e as Error)?.name === "AbortError" ? "timeout" : "provider_error");
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      let msg = "";
      try { msg = String(((await res.json()) as { error?: { message?: string } })?.error?.message ?? ""); } catch { /* abaikan */ }
      if (res.status === 429) throw new GenerateError("provider_quota");
      if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(msg))) throw new GenerateError("provider_auth");
      if (res.status === 404) throw new GenerateError("provider_model");
      throw new GenerateError("provider_error");
    }

    let data: { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
    try { data = await res.json(); } catch { throw new GenerateError("provider_error"); }
    const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
    if (!text) throw new GenerateError(data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason === "SAFETY" ? "provider_blocked" : "provider_error");
    return text;
  };
}
