import type { SupabaseClient } from "@supabase/supabase-js";
import type { CloudApi, CloudRow } from "./sync";

export type SyncErrorKind = "network" | "auth" | "cloud";
export class SyncError extends Error {
  constructor(public kind: SyncErrorKind, message: string = kind) { super(message); }
}

interface PgErr { message?: string; code?: string; status?: number }
function toSyncError(e: PgErr | null | undefined): SyncError {
  const msg = String(e?.message ?? "");
  if (e?.status === 401 || e?.status === 403 || /jwt|not authenticated|permission denied|row-level security/i.test(msg) || e?.code === "42501") return new SyncError("auth", msg);
  if (/fetch|network|failed to|timeout|ENOTFOUND|ECONN/i.test(msg) || e?.status === 0) return new SyncError("network", msg);
  return new SyncError("cloud", msg);
}
async function run<T>(p: PromiseLike<{ data: T | null; error: PgErr | null }>): Promise<T> {
  let res;
  try { res = await p; } catch (e) { throw new SyncError("network", (e as Error)?.message); }
  if (res.error) throw toSyncError(res.error);
  return res.data as T;
}

/** Implementasi CloudApi di atas Supabase. Keamanan data dijaga aturan Row Level Security di basis data. */
export function createSupabaseCloud(client: SupabaseClient): CloudApi {
  const table = () => client.from("projects");
  return {
    async listMeta(onlyId) {
      const q = table().select("id,name,version,updated_at,deleted_at");
      return (await run<CloudRow[]>(onlyId ? q.eq("id", onlyId) : q)) ?? [];
    },
    async getXml(id) {
      const row = await run<{ bpmn_xml: string }>(table().select("bpmn_xml").eq("id", id).single());
      return row.bpmn_xml;
    },
    async insert(p) {
      const row = await run<{ version: number }>(table().insert(p).select("version").single());
      return { version: row.version };
    },
    async update(id, expectedVersion, patch) {
      const rows = await run<{ version: number }[]>(
        table().update({ ...patch, version: expectedVersion + 1, updated_at: new Date().toISOString() }).eq("id", id).eq("version", expectedVersion).select("version"),
      );
      return rows && rows.length > 0 ? { version: rows[0].version } : null;
    },
  };
}
