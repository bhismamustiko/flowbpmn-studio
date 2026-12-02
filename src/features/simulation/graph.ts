/* eslint-disable @typescript-eslint/no-explicit-any */
import { BpmnModdle } from "bpmn-moddle";
import { parseCondition, type Condition } from "@/features/bpmn/condition";
import { TASK_TYPES } from "@/features/bpmn/validator";

export type SimNodeType = "start" | "task" | "end" | "xor" | "other";
export interface SimNode { id: string; name: string; type: SimNodeType; bpmnType: string; outgoing: string[]; incoming: string[] }
export interface SimFlow { id: string; name: string; source: string; target: string; conditionRaw: string; condition: Condition | null; isDefault: boolean }
export interface SimGraph { nodes: Map<string, SimNode>; flows: Map<string, SimFlow>; startId: string | null }

const IGNORED = new Set(["bpmn:DataObject", "bpmn:DataObjectReference", "bpmn:DataStoreReference", "bpmn:TextAnnotation", "bpmn:Association", "bpmn:Group"]);
const typeOf = (t: string): SimNodeType =>
  t === "bpmn:StartEvent" ? "start" : t === "bpmn:EndEvent" ? "end" : t === "bpmn:ExclusiveGateway" ? "xor" : TASK_TYPES.has(t) ? "task" : "other";

/** Mengubah BPMN XML menjadi graf sederhana untuk mesin simulasi (proses dalam Pool ikut dibaca). */
export async function buildGraph(xml: string): Promise<SimGraph> {
  const { rootElement: defs } = await new BpmnModdle().fromXML(xml);
  const nodes = new Map<string, SimNode>();
  const flows = new Map<string, SimFlow>();
  const rawFlows: any[] = [];
  const defaults = new Map<string, string>();

  for (const p of (defs.rootElements ?? []).filter((r: any) => r.$type === "bpmn:Process")) {
    for (const el of p.flowElements ?? []) {
      if (el.$type === "bpmn:SequenceFlow") { rawFlows.push(el); continue; }
      if (IGNORED.has(el.$type)) continue;
      nodes.set(el.id, { id: el.id, name: el.name?.trim() ?? "", type: typeOf(el.$type), bpmnType: el.$type.replace("bpmn:", ""), outgoing: [], incoming: [] });
      if (el.default) defaults.set(el.id, el.default.id);
    }
  }
  for (const f of rawFlows) {
    const s = f.sourceRef?.id, t = f.targetRef?.id;
    if (!s || !t || !nodes.has(s) || !nodes.has(t)) continue;
    const raw: string = f.conditionExpression?.body?.trim() ?? "";
    flows.set(f.id, { id: f.id, name: f.name?.trim() ?? "", source: s, target: t, conditionRaw: raw, condition: raw ? parseCondition(raw) : null, isDefault: defaults.get(s) === f.id });
    nodes.get(s)!.outgoing.push(f.id);
    nodes.get(t)!.incoming.push(f.id);
  }
  const startId = [...nodes.values()].find((n) => n.type === "start")?.id ?? null;
  return { nodes, flows, startId };
}
