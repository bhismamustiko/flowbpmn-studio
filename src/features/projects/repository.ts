import { openDB, type IDBPDatabase } from "idb";
import { EMPTY_DIAGRAM } from "@/features/bpmn/template";

/** Catatan sinkronisasi: versi cloud terakhir yang diketahui dan versi lokal saat itu. */
export interface SyncInfo { ownerId: string; cloudVersion: number; localVersion: number }

export interface Project {
  id: string;
  name: string;
  bpmnXml: string;
  createdAt: number;
  updatedAt: number;
  storageLocation: "local";
  version: number;
  sync?: SyncInfo;
  /** Tanda hapus: disimpan sampai penghapusan sempat diteruskan ke cloud. */
  deleted?: boolean;
}

/** Proyek perlu dikirim ke cloud jika belum pernah disinkronkan atau berubah sejak sinkronisasi terakhir. */
export const isDirty = (p: Project) => !p.sync || p.sync.localVersion !== p.version;

export function createRepository(dbName = "flowbpmn-studio") {
  let dbPromise: Promise<IDBPDatabase> | null = null;
  const db = () => (dbPromise ??= openDB(dbName, 1, { upgrade(d) { d.createObjectStore("projects", { keyPath: "id" }); } }));

  const listAll = async (): Promise<Project[]> => (await (await db()).getAll("projects")) as Project[];
  const getRaw = async (id: string) => (await (await db()).get("projects", id)) as Project | undefined;
  const putProject = async (p: Project) => { await (await db()).put("projects", p); };
  const removeProject = async (id: string) => { await (await db()).delete("projects", id); };

  const listProjects = async (): Promise<Project[]> => (await listAll()).filter((p) => !p.deleted).sort((a, b) => b.updatedAt - a.updatedAt);
  const getProject = async (id: string) => { const p = await getRaw(id); return p && !p.deleted ? p : undefined; };

  const createProject = async (name: string, bpmnXml: string = EMPTY_DIAGRAM): Promise<Project> => {
    const now = Date.now();
    const p: Project = { id: crypto.randomUUID(), name, bpmnXml, createdAt: now, updatedAt: now, storageLocation: "local", version: 1 };
    await putProject(p);
    return p;
  };

  const update = async (id: string, patch: (p: Project) => void): Promise<Project> => {
    const p = await getProject(id);
    if (!p) throw new Error("Project not found");
    patch(p);
    p.updatedAt = Date.now();
    p.version += 1;
    await putProject(p);
    return p;
  };

  const saveProjectXml = (id: string, bpmnXml: string) => update(id, (p) => { p.bpmnXml = bpmnXml; });
  const renameProject = (id: string, name: string) => update(id, (p) => { p.name = name; });

  const deleteProject = async (id: string) => {
    const p = await getRaw(id);
    if (!p) return;
    if (p.sync) { p.deleted = true; p.version += 1; p.updatedAt = Date.now(); await putProject(p); } // tanda hapus, diteruskan ke cloud saat sinkron
    else await removeProject(id);
  };

  const duplicateProject = async (id: string, suffix: string): Promise<Project> => {
    const src = await getProject(id);
    if (!src) throw new Error("Project not found");
    return createProject(`${src.name} ${suffix}`, src.bpmnXml);
  };

  /** Menandai proyek sudah selaras dengan cloud tanpa mengubah isi, versi, atau waktu ubah. */
  const markSynced = async (id: string, sync: SyncInfo) => {
    const p = await getRaw(id);
    if (p) await putProject({ ...p, sync });
  };

  return { listAll, getRaw, putProject, removeProject, listProjects, getProject, createProject, saveProjectXml, renameProject, deleteProject, duplicateProject, markSynced };
}
export type Repository = ReturnType<typeof createRepository>;

const repo = createRepository();
export const { listProjects, getProject, createProject, saveProjectXml, renameProject, deleteProject, duplicateProject } = repo;
export const appRepository = repo;
