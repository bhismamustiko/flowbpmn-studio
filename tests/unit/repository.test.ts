import "fake-indexeddb/auto";
import { describe, it, expect } from "vitest";
import { createProject, deleteProject, duplicateProject, getProject, listProjects, renameProject, saveProjectXml } from "@/features/projects/repository";

describe("project repository (IndexedDB)", () => {
  it("membuat dan membaca proyek dengan XML BPMN", async () => {
    const p = await createProject("Magang");
    const got = await getProject(p.id);
    expect(got?.name).toBe("Magang");
    expect(got?.bpmnXml).toContain("bpmn:definitions");
  });
  it("menyimpan XML baru dan menaikkan versi", async () => {
    const p = await createProject("A");
    const saved = await saveProjectXml(p.id, "<x/>");
    expect(saved.version).toBe(2);
    expect((await getProject(p.id))?.bpmnXml).toBe("<x/>");
  });
  it("mengganti nama, menggandakan, dan menghapus", async () => {
    const p = await createProject("Asli");
    await renameProject(p.id, "Baru");
    const copy = await duplicateProject(p.id, "(salinan)");
    expect(copy.name).toBe("Baru (salinan)");
    expect(copy.id).not.toBe(p.id);
    await deleteProject(p.id);
    expect(await getProject(p.id)).toBeUndefined();
    expect((await listProjects()).some((x) => x.id === copy.id)).toBe(true);
  });
  it("menolak menyimpan proyek yang tidak ada", async () => {
    await expect(saveProjectXml("tidak-ada", "<x/>")).rejects.toThrow();
  });
});
