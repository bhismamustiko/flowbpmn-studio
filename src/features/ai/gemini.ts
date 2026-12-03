import { GenerateError } from "./errors";

export type ModelCaller = (system: string, user: string) => Promise<string>;
/** Urutan model yang dicoba. Google sering mengganti nama dan akses model, jadi bila satu tidak ditemukan, berikutnya dicoba. */
export const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"];
export const DEFAULT_MODEL = DEFAULT_MODELS[0];

interface Opts { apiKey: string; model?: string; fetchImpl?: typeof fetch; timeoutMs?: number }

/** Memanggil Gemini (generateContent) dari server. Kunci hanya dikirim lewat header dan tidak pernah dicatat atau dikembalikan. */
export function createGeminiCaller({ apiKey, model, fetchImpl = fetch, timeoutMs = 25_000 }: Opts): ModelCaller {
  const models = model ? [model, ...DEFAULT_MODELS.filter((m) => m !== model)] : DEFAULT_MODELS;
  const callOne = async (model: string, system: string, user: string): Promise<string> => {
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

  return async (system, user) => {
    for (const m of models) {
      try { return await callOne(m, system, user); }
      catch (e) { if (!(e instanceof GenerateError && e.code === "provider_model")) throw e; }
    }
    throw new GenerateError("provider_model");
  };
}
