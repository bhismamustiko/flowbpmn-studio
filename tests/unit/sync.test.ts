import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import { createRepository, isDirty, type Repository } from "@/features/projects/repository";
import { syncProjects, type CloudApi, type CloudPatch, type CloudRow } from "@/features/sync/sync";

/** Cloud tiruan di memori yang meniru aturan versi (bentrok = null), seperti basis data sungguhan. */
function fakeCloud() {
  const rows = new Map<string, { id: string; name: string; bpmn_xml: string; version: number; updated_at: string; deleted_at: string | null }>();
  let clock = 1_700_000_000_000;
  const stamp = () => new Date((clock += 1000)).toISOString();
  const api: CloudApi & { rows: typeof rows; calls: string[] } = {
    rows, calls: [],
    async listMeta(onlyId) { api.calls.push("list"); return [...rows.values()].filter((r) => !onlyId || r.id === onlyId).map((r): CloudRow => ({ id: r.id, name: r.name, version: r.version, updated_at: r.updated_at, deleted_at: r.deleted_at })); },
    async getXml(id) { api.calls.push("getXml"); return rows.get(id)!.bpmn_xml; },
    async insert(p) { api.calls.push("insert"); if (rows.has(p.id)) throw new Error("duplicate"); rows.set(p.id, { ...p, version: 1, updated_at: stamp(), deleted_at: null }); return { version: 1 }; },
    async update(id, expected, patch: CloudPatch) {
      api.calls.push("update");
      const r = rows.get(id);
      if (!r || r.version !== expected) return null;
      Object.assign(r, patch, { version: expected + 1, updated_at: stamp() });
      return { version: r.version };
    },
  };
  return api;
}

const U = "user-1";
let cloud: ReturnType<typeof fakeCloud>;
let A: Repository, B: Repository;
let n = 0;
beforeEach(() => { cloud = fakeCloud(); n++; A = createRepository(`dev-a-${n}`); B = createRepository(`dev-b-${n}`); });
const sync = (r: Repository, opts = {}) => syncProjects(r, cloud, U, opts);

describe("sinkronisasi proyek", () => {
  it("mengunggah proyek lokal baru dan menandainya tersinkron", async () => {
    const p = await A.createProject("Magang", "<x/>");
    expect(isDirty(p)).toBe(true);
    const r = await sync(A);
    expect(r).toMatchObject({ pushed: 1, pulled: 0, conflicts: 0 });
    expect(cloud.rows.get(p.id)).toMatchObject({ name: "Magang", bpmn_xml: "<x/>", version: 1, deleted_at: null });
    expect(isDirty((await A.getProject(p.id))!)).toBe(false);
  });

  it("tanpa perubahan, sinkron berikutnya tidak menulis apa pun", async () => {
    await A.createProject("A", "<x/>");
    await sync(A);
    const before = cloud.calls.filter((c) => c === "insert" || c === "update").length;
    expect(await sync(A)).toMatchObject({ pushed: 0, pulled: 0, conflicts: 0 });
    expect(cloud.calls.filter((c) => c === "insert" || c === "update").length).toBe(before);
  });

  it("perangkat kedua mengunduh proyek dari cloud dengan id yang sama", async () => {
    const p = await A.createProject("Magang", "<x/>");
    await sync(A);
    expect(await sync(B)).toMatchObject({ pulled: 1 });
    const got = await B.getProject(p.id);
    expect(got).toMatchObject({ name: "Magang", bpmnXml: "<x/>" });
    expect(isDirty(got!)).toBe(false);
  });

  it("perubahan lokal diteruskan, perubahan dari perangkat lain diunduh", async () => {
    const p = await A.createProject("V1", "<v1/>");
    await sync(A); await sync(B);
    await A.saveProjectXml(p.id, "<v2/>");
    expect(await sync(A)).toMatchObject({ pushed: 1 });
    expect(cloud.rows.get(p.id)!.version).toBe(2);
    expect(await sync(B)).toMatchObject({ pulled: 1 });
    expect((await B.getProject(p.id))!.bpmnXml).toBe("<v2/>");
  });

  it("KONFLIK: kedua sisi berubah, tidak ada yang hilang (versi cloud menjadi salinan)", async () => {
    const p = await A.createProject("Proses", "<awal/>");
    await sync(A); await sync(B);
    await A.saveProjectXml(p.id, "<dari-A/>");
    await B.saveProjectXml(p.id, "<dari-B/>");
    await sync(A);                                   // A lebih dulu: cloud = dari-A
    const r = await sync(B, { conflictSuffix: "(konflik)" });
    expect(r.conflicts).toBe(1);
    const all = await B.listProjects();
    expect(all).toHaveLength(2);
    const main = all.find((x) => x.id === p.id)!;
    const copy = all.find((x) => x.id !== p.id)!;
    expect(main.bpmnXml).toBe("<dari-B/>");           // pekerjaan lokal B tetap utama
    expect(copy).toMatchObject({ name: "Proses (konflik)", bpmnXml: "<dari-A/>" }); // pekerjaan A diselamatkan
    expect(cloud.rows.get(p.id)!.bpmn_xml).toBe("<dari-B/>");
    expect(cloud.rows.get(copy.id)!.bpmn_xml).toBe("<dari-A/>"); // salinan juga aman di cloud
    expect(isDirty(main)).toBe(false);
    expect(isDirty(copy)).toBe(false);
  });

  it("menghapus di satu perangkat menghapus di perangkat lain", async () => {
    const p = await A.createProject("Hapus aku", "<x/>");
    await sync(A); await sync(B);
    await A.deleteProject(p.id);
    expect(await A.getProject(p.id)).toBeUndefined();          // langsung hilang dari daftar
    expect((await A.getRaw(p.id))?.deleted).toBe(true);        // tanda hapus menunggu sinkron
    expect(await sync(A)).toMatchObject({ deletedCloud: 1 });
    expect(await A.getRaw(p.id)).toBeUndefined();
    expect(cloud.rows.get(p.id)!.deleted_at).not.toBeNull();
    expect(await sync(B)).toMatchObject({ removedLocal: 1 });
    expect(await B.getRaw(p.id)).toBeUndefined();
  });

  it("proyek yang belum pernah tersinkron langsung dihapus bersih (tanpa tanda hapus)", async () => {
    const p = await A.createProject("Lokal saja", "<x/>");
    await A.deleteProject(p.id);
    expect(await A.getRaw(p.id)).toBeUndefined();
  });

  it("diedit di perangkat lain lalu dihapus di sini: edit tersebut menang, proyek tidak hilang", async () => {
    const p = await A.createProject("P", "<v1/>");
    await sync(A); await sync(B);
    await B.saveProjectXml(p.id, "<edit-B/>"); await sync(B);
    await A.deleteProject(p.id);
    await sync(A);
    expect((await A.getProject(p.id))!.bpmnXml).toBe("<edit-B/>");
    expect(cloud.rows.get(p.id)!.deleted_at).toBeNull();
  });

  it("dihapus di cloud tetapi ada perubahan lokal: dipulihkan, perubahan tidak dibuang", async () => {
    const p = await A.createProject("P", "<v1/>");
    await sync(A); await sync(B);
    await B.deleteProject(p.id); await sync(B);
    await A.saveProjectXml(p.id, "<kerja-penting/>");
    await sync(A);
    expect(cloud.rows.get(p.id)).toMatchObject({ deleted_at: null, bpmn_xml: "<kerja-penting/>" });
    expect((await A.getProject(p.id))!.bpmnXml).toBe("<kerja-penting/>");
  });

  it("proyek milik akun lain di browser yang sama tidak pernah diunggah ke akun ini", async () => {
    const p = await A.createProject("Rahasia akun lain", "<x/>");
    await syncProjects(A, cloud, "user-lain");
    expect(cloud.rows.get(p.id)).toBeDefined();
    const r = await syncProjects(A, cloud, "user-2");
    expect(r.skippedOtherAccount).toBe(1);
    expect(cloud.rows.get(p.id)!.version).toBe(1);
    const fresh = await A.createProject("Dibuat saat belum login", "<y/>");
    await syncProjects(A, cloud, "user-2");
    expect(cloud.rows.get(fresh.id)).toBeDefined();   // proyek anonim ikut ke akun yang login
  });

  it("sinkron satu proyek tidak menyentuh proyek lain", async () => {
    const a = await A.createProject("A", "<a/>");
    const b = await A.createProject("B", "<b/>");
    await sync(A, { onlyId: a.id });
    expect(cloud.rows.has(a.id)).toBe(true);
    expect(cloud.rows.has(b.id)).toBe(false);
  });

  it("bentrok balapan (versi cloud berubah di tengah) tidak menimpa dan dicoba lagi nanti", async () => {
    const p = await A.createProject("P", "<v1/>");
    await sync(A);
    await A.saveProjectXml(p.id, "<v2/>");
    const racy: CloudApi = { ...cloud, update: async () => null };
    const r = await syncProjects(A, racy, U);
    expect(r.retry).toBe(1);
    expect(isDirty((await A.getProject(p.id))!)).toBe(true);   // masih menunggu dikirim
    expect(cloud.rows.get(p.id)!.bpmn_xml).toBe("<v1/>");
  });

  it("gagal jaringan di tengah jalan: data lokal utuh dan bisa diulang", async () => {
    const p = await A.createProject("P", "<x/>");
    const down: CloudApi = { ...cloud, insert: async () => { throw new Error("jaringan putus"); } };
    await expect(syncProjects(A, down, U)).rejects.toThrow();
    expect((await A.getProject(p.id))!.bpmnXml).toBe("<x/>");
    expect(await sync(A)).toMatchObject({ pushed: 1 });
  });
});
