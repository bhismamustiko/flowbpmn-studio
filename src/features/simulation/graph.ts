/* eslint-disable @typescript-eslint/no-explicit-any */
import { BpmnModdle } from "bpmn-moddle";
import { parseCondition, type Condition } from "@/features/bpmn/condition";
import { TASK_TYPES } from "@/features/bpmn/validator";

export type SimNodeType = "start" | "task" | "end" | "xor" | "and" | "event" | "other";
export type EventKind = "message" | "timer" | "signal" | "other";
export interface SimNode {
  id: string; name: string; type: SimNodeType; bpmnType: string; processId: string;
  eventKind?: EventKind; catching?: boolean; outgoing: string[]; incoming: string[]; msgIn: string[]; msgOut: string[];
}
export interface SimFlow { id: string; name: string; source: string; target: string; conditionRaw: string; condition: Condition | null; isDefault: boolean }
export interface SimMessage { id: string; name: string; source: string; target: string; fromName: string; toName: string }
export interface SimProcess { id: string; name: string; starts: { id: string; name: string }[] }
export interface SimGraph { nodes: Map<string, SimNode>; flows: Map<string, SimFlow>; messages: Map<string, SimMessage>; processes: SimProcess[]; startId: string | null }

const IGNORED = new Set(["bpmn:DataObject", "bpmn:DataObjectReference", "bpmn:DataStoreReference", "bpmn:TextAnnotation", "bpmn:Association", "bpmn:Group"]);
const typeOf = (t: string): SimNodeType =>
  t === "bpmn:StartEvent" ? "start" : t === "bpmn:EndEvent" ? "end" : t === "bpmn:ExclusiveGateway" ? "xor" : t === "bpmn:ParallelGateway" ? "and"
  : t === "bpmn:IntermediateCatchEvent" || t === "bpmn:IntermediateThrowEvent" ? "event" : TASK_TYPES.has(t) ? "task" : "other";
const kindOf = (el: any): EventKind => {
  const d = el.eventDefinitions?.[0]?.$type;
  return d === "bpmn:MessageEventDefinition" ? "message" : d === "bpmn:TimerEventDefinition" ? "timer" : d === "bpmn:SignalEventDefinition" ? "signal" : "other";
};

/** Mengubah BPMN XML menjadi graf sederhana untuk mesin simulasi. Setiap proses (Pool) dicatat terpisah. */
export async function buildGraph(xml: string): Promise<SimGraph> {
  const { rootElement: defs } = await new BpmnModdle().fromXML(xml);
  const nodes = new Map<string, SimNode>();
  const flows = new Map<string, SimFlow>();
  const messages = new Map<string, SimMessage>();
  const processes: SimProcess[] = [];
  const rawFlows: any[] = [];
  const defaults = new Map<string, string>();

  const poolName = new Map<string, string>();
  for (const r of defs.rootElements ?? []) if (r.$type === "bpmn:Collaboration") for (const p of r.participants ?? []) if (p.processRef) poolName.set(p.processRef.id, p.name?.trim() ?? "");

  for (const p of (defs.rootElements ?? []).filter((r: any) => r.$type === "bpmn:Process")) {
    const sp: SimProcess = { id: p.id, name: poolName.get(p.id) || p.name?.trim() || p.id, starts: [] };
    processes.push(sp);
    for (const el of p.flowElements ?? []) {
      if (el.$type === "bpmn:SequenceFlow") { rawFlows.push(el); continue; }
      if (IGNORED.has(el.$type)) continue;
      const type = typeOf(el.$type);
      const node: SimNode = { id: el.id, name: el.name?.trim() ?? "", type, bpmnType: el.$type.replace("bpmn:", ""), processId: p.id, outgoing: [], incoming: [], msgIn: [], msgOut: [] };
      if (type === "event") { node.eventKind = kindOf(el); node.catching = el.$type === "bpmn:IntermediateCatchEvent"; }
      nodes.set(el.id, node);
      if (type === "start") sp.starts.push({ id: el.id, name: node.name || el.id });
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
  const parts = new Map<string, string>();
  for (const r of defs.rootElements ?? []) if (r.$type === "bpmn:Collaboration") {
    for (const pt of r.participants ?? []) parts.set(pt.id, pt.name?.trim() || pt.id);
    for (const m of r.messageFlows ?? []) {
      const s = m.sourceRef?.id, t = m.targetRef?.id;
      if (!s || !t) continue;
      const nm = (id: string) => nodes.get(id)?.name || parts.get(id) || id;
      messages.set(m.id, { id: m.id, name: m.name?.trim() ?? "", source: s, target: t, fromName: nm(s), toName: nm(t) });
      nodes.get(s)?.msgOut.push(m.id);
      nodes.get(t)?.msgIn.push(m.id);
    }
  }
  return { nodes, flows, messages, processes, startId: processes.find((p) => p.starts.length)?.starts[0].id ?? null };
}
