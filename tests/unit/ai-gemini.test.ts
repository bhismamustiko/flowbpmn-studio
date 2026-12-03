import { describe, it, expect, vi } from "vitest";
import { createGeminiCaller, DEFAULT_MODEL, DEFAULT_MODELS } from "@/features/ai/gemini";
import { GenerateError } from "@/features/ai/errors";

const ok = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const err = (status: number, message = "x") => new Response(JSON.stringify({ error: { message } }), { status });
const code = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return (e as GenerateError).code; } };
const caller = (f: typeof fetch, extra = {}) => createGeminiCaller({ apiKey: "KUNCI-RAHASIA", fetchImpl: f, ...extra });

describe("pemanggil Gemini", () => {
  it("memanggil alamat dan header yang benar; kunci tidak ada di URL atau isi", async () => {
    const f = vi.fn(async () => ok('{"a":1}'));
    expect(await caller(f as unknown as typeof fetch)("SISTEM", "PENGGUNA")).toBe('{"a":1}');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:generateContent`);
    expect(url).not.toContain("KUNCI");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KUNCI-RAHASIA");
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction.parts[0].text).toBe("SISTEM");
    expect(body.contents[0].parts[0].text).toBe("PENGGUNA");
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(init.body).not.toContain("KUNCI");
  });

  it("model bisa diganti lewat pengaturan", async () => {
    const f = vi.fn(async () => ok("{}"));
    await caller(f as unknown as typeof fetch, { model: "gemini-lain" })("s", "u");
    expect((f.mock.calls[0] as unknown as [string])[0]).toContain("/models/gemini-lain:generateContent");
  });

  it("model bawaan saat ini adalah yang direkomendasikan Google untuk proyek baru", () => {
    expect(DEFAULT_MODEL).toBe("gemini-3.5-flash-lite");
  });

  it("jika model tidak ditemukan (404), mencoba model berikutnya sampai berhasil", async () => {
    const f = vi.fn().mockResolvedValueOnce(err(404)).mockResolvedValueOnce(err(404)).mockResolvedValueOnce(ok("{}"));
    expect(await caller(f as unknown as typeof fetch)("s", "u")).toBe("{}");
    const urls = f.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(urls.map((u) => u.match(/models\/([^:]+):/)![1])).toEqual(DEFAULT_MODELS);
  });

  it("model yang Anda atur dicoba lebih dulu, lalu model cadangan", async () => {
    const f = vi.fn().mockResolvedValueOnce(err(404)).mockResolvedValueOnce(ok("{}"));
    await caller(f as unknown as typeof fetch, { model: "gemini-pilihan" })("s", "u");
    const names = f.mock.calls.map((c) => (c as unknown as [string])[0].match(/models\/([^:]+):/)![1]);
    expect(names).toEqual(["gemini-pilihan", DEFAULT_MODELS[0]]);
  });

  it("kesalahan selain 404 (misalnya kuota) tidak memicu pergantian model", async () => {
    const f = vi.fn(async () => err(429));
    expect(await code(caller(f as unknown as typeof fetch)("s", "u"))).toBe("provider_quota");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("memetakan kesalahan penyedia ke kode yang jelas", async () => {
    const run = (r: () => Response) => code(caller((async () => r()) as unknown as typeof fetch)("s", "u"));
    expect(await run(() => err(429))).toBe("provider_quota");
    expect(await run(() => err(403))).toBe("provider_auth");
    expect(await run(() => err(400, "API key not valid"))).toBe("provider_auth");
    expect(await run(() => err(400, "bad request"))).toBe("provider_error");
    expect(await run(() => err(404))).toBe("provider_model");
    expect(await run(() => err(500))).toBe("provider_error");
  });

  it("jawaban kosong atau diblokir ditangani", async () => {
    const empty = async () => new Response(JSON.stringify({ candidates: [] }), { status: 200 });
    expect(await code(caller(empty as unknown as typeof fetch)("s", "u"))).toBe("provider_error");
    const blocked = async () => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 });
    expect(await code(caller(blocked as unknown as typeof fetch)("s", "u"))).toBe("provider_blocked");
  });

  it("batas waktu dan kegagalan jaringan", async () => {
    const hang = (_u: string, init: RequestInit) => new Promise<Response>((_, rej) => init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))));
    expect(await code(caller(hang as unknown as typeof fetch, { timeoutMs: 20 })("s", "u"))).toBe("timeout");
    const down = async () => { throw new TypeError("fetch failed"); };
    expect(await code(caller(down as unknown as typeof fetch)("s", "u"))).toBe("provider_error");
  });
});
