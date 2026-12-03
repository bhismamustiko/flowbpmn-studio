import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseCloud, SyncError } from "@/features/sync/cloud";

type Result = { data: unknown; error: { message?: string; code?: string; status?: number } | null };
/** Pembangun kueri tiruan: setiap metode mengembalikan dirinya, dan `await` menghasilkan hasil yang ditentukan. */
function fakeClient(result: Result | (() => Promise<Result>)) {
  const log: { table?: string; calls: [string, unknown[]][] } = { calls: [] };
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "insert", "update", "eq", "single"]) builder[m] = (...args: unknown[]) => { log.calls.push([m, args]); return builder; };
  builder.then = (res: (v: Result) => unknown, rej: (e: unknown) => unknown) => (typeof result === "function" ? result() : Promise.resolve(result)).then(res, rej);
  const client = { from: (t: string) => { log.table = t; return builder; } } as unknown as SupabaseClient;
  return { client, log };
}
const kind = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof SyncError ? e.kind : "other"; } };

describe("penghubung Supabase", () => {
  it("listMeta hanya meminta kolom ringan dari tabel projects, dan menyaring per id bila diminta", async () => {
    const { client, log } = fakeClient({ data: [{ id: "1", name: "A", version: 1, updated_at: "x", deleted_at: null }], error: null });
    expect(await createSupabaseCloud(client).listMeta()).toHaveLength(1);
    expect(log.table).toBe("projects");
    expect(log.calls[0]).toEqual(["select", ["id,name,version,updated_at,deleted_at"]]);
    const b = fakeClient({ data: [], error: null });
    await createSupabaseCloud(b.client).listMeta("abc");
    expect(b.log.calls.map((c) => c[0])).toContain("eq");
  });

  it("update memakai pengecekan versi dan mengembalikan null bila tidak ada baris yang cocok", async () => {
    const hit = fakeClient({ data: [{ version: 3 }], error: null });
    expect(await createSupabaseCloud(hit.client).update("id", 2, { name: "B" })).toEqual({ version: 3 });
    const sent = hit.log.calls.find((c) => c[0] === "update")![1][0] as Record<string, unknown>;
    expect(sent).toMatchObject({ name: "B", version: 3 });
    expect(hit.log.calls.filter((c) => c[0] === "eq").map((c) => c[1])).toEqual([["id", "id"], ["version", 2]]);
    const miss = fakeClient({ data: [], error: null });
    expect(await createSupabaseCloud(miss.client).update("id", 2, { name: "B" })).toBeNull();
  });

  it("memetakan kesalahan: izin ditolak/JWT = auth, jaringan = network, selain itu = cloud", async () => {
    const run = (r: Result | (() => Promise<Result>)) => kind(createSupabaseCloud(fakeClient(r).client).listMeta());
    expect(await run({ data: null, error: { message: "JWT expired", status: 401 } })).toBe("auth");
    expect(await run({ data: null, error: { message: "new row violates row-level security policy", code: "42501" } })).toBe("auth");
    expect(await run({ data: null, error: { message: "TypeError: Failed to fetch" } })).toBe("network");
    expect(await run(() => Promise.reject(new TypeError("fetch failed")))).toBe("network");
    expect(await run({ data: null, error: { message: 'relation "public.projects" does not exist', code: "42P01" } })).toBe("cloud");
  });
});
