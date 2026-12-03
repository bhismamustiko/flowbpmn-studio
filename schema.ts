import { formatCondition, parseCondition } from "@/features/bpmn/condition";

export type AiType = "start" | "task" | "gateway" | "end";
export interface AiElement { id: string; type: AiType; name: string; actor: string | null }
export interface AiFlow { from: string; to: string; label: string; condition: string; isDefault: boolean }
export interface AiProcess { title: string; actors: string[]; elements: AiElement[]; flows: AiFlow[] }
export type ParseResult = { ok: true; value: AiProcess; notes: string[] } | { ok: false; errors: string[] };

export const LIMITS = { maxElements: 60, maxFlows: 120, maxActors: 8, maxName: 100, maxLabel: 60 };
const TYPES = new Set<string>(["start", "task", "gateway", "end"]);
const ID = /^[A-Za-z][A-Za-z0-9_]{0,30}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Memeriksa dan merapikan jawaban AI. Semua isi dianggap tidak tepercaya: hanya bentuk yang dikenal yang lolos. */
export function parseAiProcess(raw: unknown): ParseResult {
  const errors: string[] = [];
  const notes: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ["The answer must be a JSON object."] };

  const actors: string[] = [];
  const addActor = (a: string) => { if (a && !actors.some((x) => x.toLowerCase() === a.toLowerCase())) actors.push(a); };
  if (Array.isArray(raw.actors)) raw.actors.forEach((a) => addActor(clean(a, 60)));

  const elements: AiElement[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(raw.elements) || raw.elements.length < 2) errors.push('"elements" must be an array with at least a start and an end.');
  else if (raw.elements.length > LIMITS.maxElements) errors.push(`Too many elements (max ${LIMITS.maxElements}).`);
  else {
    for (const e of raw.elements) {
      if (!isRecord(e)) { errors.push("Every element must be an object."); continue; }
      const id = typeof e.id === "string" ? e.id : "";
      const type = typeof e.type === "string" ? e.type : "";
      if (!ID.test(id)) { errors.push(`Invalid element id "${String(e.id).slice(0, 20)}" (use letters, digits, underscore).`); continue; }
      if (ids.has(id)) { errors.push(`Duplicate element id "${id}".`); continue; }
      if (!TYPES.has(type)) { errors.push(`Element "${id}" has invalid type (use start, task, gateway, end).`); continue; }
      const name = clean(e.name, LIMITS.maxName);
      if ((type === "task" || type === "gateway") && !name) errors.push(`Element "${id}" needs a name.`);
      const actor = clean(e.actor, 60) || null;
      if (actor) addActor(actor);
      ids.add(id);
      elements.push({ id, type: type as AiType, name, actor });
    }
  }
  if (actors.length > LIMITS.maxActors) errors.push(`Too many actors (max ${LIMITS.maxActors}).`);

  const flows: AiFlow[] = [];
  if (!Array.isArray(raw.flows) || raw.flows.length < 1) errors.push('"flows" must be a non-empty array.');
  else if (raw.flows.length > LIMITS.maxFlows) errors.push(`Too many flows (max ${LIMITS.maxFlows}).`);
  else {
    const seen = new Set<string>();
    for (const f of raw.flows) {
      if (!isRecord(f)) { errors.push("Every flow must be an object."); continue; }
      const from = String(f.from ?? ""), to = String(f.to ?? "");
      if (!ids.has(from) || !ids.has(to)) { errors.push(`Flow ${from}→${to} refers to an element that does not exist.`); continue; }
      if (from === to) { errors.push(`Flow from "${from}" to itself is not allowed.`); continue; }
      if (seen.has(`${from}>${to}`)) continue;
      seen.add(`${from}>${to}`);
      flows.push({ from, to, label: clean(f.label, LIMITS.maxLabel), condition: clean(f.condition, 120), isDefault: f.default === true || f.isDefault === true });
    }
  }
  if (errors.length) return { ok: false, errors };

  const byId = new Map(elements.map((e) => [e.id, e]));
  const outs = (id: string) => flows.filter((f) => f.from === id);
  const ins = (id: string) => flows.filter((f) => f.to === id);
  const starts = elements.filter((e) => e.type === "start");
  if (starts.length !== 1) errors.push(`There must be exactly one start event (found ${starts.length}).`);
  if (!elements.some((e) => e.type === "end")) errors.push("There must be at least one end event.");
  for (const e of elements) {
    const o = outs(e.id).length, i = ins(e.id).length;
    if (e.type === "start" && i > 0) errors.push(`Start "${e.id}" must have no incoming flow.`);
    if (e.type === "start" && o !== 1) errors.push(`Start "${e.id}" must have exactly one outgoing flow.`);
    if (e.type === "end" && o > 0) errors.push(`End "${e.id}" must have no outgoing flow.`);
    if (e.type !== "start" && i === 0) errors.push(`Element "${e.id}" has no incoming flow.`);
    if (e.type === "task" && o !== 1) errors.push(`Task "${e.id}" must have exactly one outgoing flow (use a gateway to split).`);
    if (e.type === "gateway" && o === 0) errors.push(`Gateway "${e.id}" has no outgoing flow.`);
  }
  if (errors.length) return { ok: false, errors };

  // Kondisi hanya dipertahankan pada gateway yang bercabang dan semua cabangnya terbaca; selain itu mode pilih manual.
  for (const g of elements.filter((e) => e.type === "gateway")) {
    const go = outs(g.id);
    if (go.length >= 2) {
      const valid = go.every((f) => f.isDefault || parseCondition(f.condition)) && go.some((f) => !f.isDefault) && go.filter((f) => f.isDefault).length <= 1;
      if (valid) {
        go.forEach((f) => { f.condition = f.isDefault ? "" : formatCondition(parseCondition(f.condition)!); });
        continue;
      }
      if (go.some((f) => f.condition || f.isDefault)) notes.push(`Gateway "${g.name}": conditions were unclear, so its branch is chosen manually in the simulation.`);
    }
    go.forEach((f) => { f.condition = ""; f.isDefault = false; });
  }
  for (const e of elements.filter((x) => x.type !== "gateway")) outs(e.id).forEach((f) => { f.condition = ""; f.isDefault = false; });
  void byId;

  return { ok: true, notes, value: { title: clean(raw.title, 100) || "Proses dari AI", actors, elements, flows } };
}
