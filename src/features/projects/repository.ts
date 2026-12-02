import { openDB, type IDBPDatabase } from "idb";
import { EMPTY_DIAGRAM } from "@/features/bpmn/template";

export interface Project {
  id: string;
  name: string;
  bpmnXml: string;
  createdAt: number;
  updatedAt: number;
  storageLocation: "local";
  version: number;
}

let dbPromise: Promise<IDBPDatabase> | null = null;
const db = () =>
  (dbPromise ??= openDB("flowbpmn-studio", 1, {
    upgrade(d) { d.createObjectStore("projects", { keyPath: "id" }); },
  }));

export async function listProjects(): Promise<Project[]> {
  const all = (await (await db()).getAll("projects")) as Project[];
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<Project | undefined> {
  return (await (await db()).get("projects", id)) as Project | undefined;
}

export async function createProject(name: string, bpmnXml: string = EMPTY_DIAGRAM): Promise<Project> {
  const now = Date.now();
  const p: Project = { id: crypto.randomUUID(), name, bpmnXml, createdAt: now, updatedAt: now, storageLocation: "local", version: 1 };
  await (await db()).put("projects", p);
  return p;
}

async function update(id: string, patch: (p: Project) => void): Promise<Project> {
  const d = await db();
  const p = (await d.get("projects", id)) as Project | undefined;
  if (!p) throw new Error("Project not found");
  patch(p);
  p.updatedAt = Date.now();
  p.version += 1;
  await d.put("projects", p);
  return p;
}

export const saveProjectXml = (id: string, bpmnXml: string) => update(id, (p) => { p.bpmnXml = bpmnXml; });
export const renameProject = (id: string, name: string) => update(id, (p) => { p.name = name; });
export const deleteProject = async (id: string) => { await (await db()).delete("projects", id); };

export async function duplicateProject(id: string, suffix: string): Promise<Project> {
  const src = await getProject(id);
  if (!src) throw new Error("Project not found");
  return createProject(`${src.name} ${suffix}`, src.bpmnXml);
}
