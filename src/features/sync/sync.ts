import type { Project, Repository } from "@/features/projects/repository";
import { isDirty } from "@/features/projects/repository";

export interface CloudRow { id: string; name: string; version: number; updated_at: string; deleted_at: string | null }
export interface CloudPatch { name?: string; bpmn_xml?: string; deleted_at?: string | null }

/** Antarmuka ke cloud. Dipisah dari Supabase supaya logika sinkronisasi bisa diuji penuh. */
export interface CloudApi {
  listMeta(onlyId?: string): Promise<CloudRow[]>;
  getXml(id: string): Promise<string>;
  insert(p: { id: string; name: string; bpmn_xml: string }): Promise<{ version: number }>;
  /** Mengembalikan null bila versi di cloud sudah berubah (bentrok), tanpa menulis apa pun. */
  update(id: string, expectedVersion: number, patch: CloudPatch): Promise<{ version: number } | null>;
}

export interface SyncResult { pushed: number; pulled: number; conflicts: number; removedLocal: number; deletedCloud: number; skippedOtherAccount: number; retry: number }
export interface SyncOptions { onlyId?: string; conflictSuffix?: string }

const empty = (): SyncResult => ({ pushed: 0, pulled: 0, conflicts: 0, removedLocal: 0, deletedCloud: 0, skippedOtherAccount: 0, retry: 0 });

/**
 * Menyelaraskan proyek lokal dengan cloud untuk satu akun.
 * Prinsip: tidak ada pekerjaan yang hilang diam-diam. Jika kedua sisi berubah, versi cloud disimpan sebagai salinan "(konflik)"
 * dan versi lokal tetap menjadi proyek utama.
 */
export async function syncProjects(repo: Repository, cloud: CloudApi, userId: string, opts: SyncOptions = {}): Promise<SyncResult> {
  const out = empty();
  const suffix = opts.conflictSuffix ?? "(konflik)";
  const rows = new Map((await cloud.listMeta(opts.onlyId)).map((r) => [r.id, r]));
  const locals = (await repo.listAll()).filter((p) => !opts.onlyId || p.id === opts.onlyId);

  const synced = async (p: Project, cloudVersion: number) => repo.markSynced(p.id, { ownerId: userId, cloudVersion, localVersion: p.version });
  const pullInto = async (row: CloudRow, existing?: Project) => {
    const xml = await cloud.getXml(row.id);
    const version = (existing?.version ?? 0) + 1;
    await repo.putProject({
      id: row.id, name: row.name, bpmnXml: xml, createdAt: existing?.createdAt ?? Date.parse(row.updated_at), updatedAt: Date.parse(row.updated_at),
      storageLocation: "local", version, sync: { ownerId: userId, cloudVersion: row.version, localVersion: version },
    });
    out.pulled++;
  };
  const insertLocal = async (p: Project) => { const r = await cloud.insert({ id: p.id, name: p.name, bpmn_xml: p.bpmnXml }); await synced(p, r.version); out.pushed++; };
  const pushOver = async (p: Project, row: CloudRow, patch: CloudPatch = {}) => {
    const r = await cloud.update(p.id, row.version, { name: p.name, bpmn_xml: p.bpmnXml, ...patch });
    if (!r) { out.retry++; return false; }
    await synced(p, r.version);
    out.pushed++;
    return true;
  };

  for (const p of locals) {
    if (p.sync && p.sync.ownerId !== userId) { out.skippedOtherAccount++; continue; } // milik akun lain di browser ini: jangan diunggah
    const row = rows.get(p.id);

    if (p.deleted) { // tanda hapus lokal
      if (!row || row.deleted_at) { await repo.removeProject(p.id); out.removedLocal++; continue; }
      if (p.sync && row.version !== p.sync.cloudVersion) { await repo.putProject({ ...p, deleted: false }); await pullInto(row, { ...p, deleted: false }); continue; } // diedit di tempat lain: perubahan itu menang
      const r = await cloud.update(p.id, row.version, { deleted_at: new Date().toISOString() });
      if (!r) { out.retry++; continue; }
      await repo.removeProject(p.id);
      out.deletedCloud++;
      continue;
    }

    if (!row) { await insertLocal(p); continue; } // belum ada di cloud (atau baris cloud hilang): unggah

    if (row.deleted_at) { // dihapus di tempat lain
      if (isDirty(p)) await pushOver(p, row, { deleted_at: null }); // ada perubahan lokal: dipulihkan, perubahan Anda tidak dibuang
      else { await repo.removeProject(p.id); out.removedLocal++; }
      continue;
    }

    const remoteChanged = !p.sync || row.version !== p.sync.cloudVersion;
    const localDirty = isDirty(p);
    if (!remoteChanged && !localDirty) continue;
    if (localDirty && !remoteChanged) { await pushOver(p, row); continue; }
    if (remoteChanged && !localDirty) { await pullInto(row, p); continue; }

    // keduanya berubah: simpan versi cloud sebagai salinan, versi lokal tetap utama
    const xml = await cloud.getXml(row.id);
    const copy = await repo.createProject(`${row.name} ${suffix}`, xml);
    await insertLocal(copy);
    if (await pushOver(p, row)) out.conflicts++;
  }

  if (!opts.onlyId) {
    const known = new Set(locals.map((p) => p.id));
    for (const row of rows.values()) if (!known.has(row.id) && !row.deleted_at) await pullInto(row);
  }
  return out;
}
