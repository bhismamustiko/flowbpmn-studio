/* eslint-disable @typescript-eslint/no-explicit-any */
import { BpmnModdle } from "bpmn-moddle";
import { parseCondition } from "./condition";

export type IssueLevel = "error" | "warning" | "info";
export type IssueCode =
  | "xmlInvalid" | "noStart" | "noEnd" | "multipleStart" | "startNoOutgoing" | "startHasIncoming"
  | "endNoIncoming" | "noOutgoing" | "noIncoming" | "unreachable" | "xorMissingCondition"
  | "xorNoDefault" | "xorManual" | "xorBadDefault" | "conditionInvalid" | "unsupported" | "emptyName" | "brokenFlow";

export interface ValidationIssue {
  level: IssueLevel;
  code: IssueCode;
  elementId?: string;
  name?: string;
  type?: string;
  detail?: string;
}

export const TASK_TYPES = new Set(["bpmn:Task", "bpmn:UserTask", "bpmn:ManualTask", "bpmn:ServiceTask", "bpmn:ScriptTask", "bpmn:SendTask", "bpmn:ReceiveTask", "bpmn:BusinessRuleTask"]);
const SUPPORTED = new Set([...TASK_TYPES, "bpmn:StartEvent", "bpmn:EndEvent", "bpmn:ExclusiveGateway", "bpmn:SequenceFlow", "bpmn:IntermediateCatchEvent", "bpmn:IntermediateThrowEvent", "bpmn:ParallelGateway"]);
const IGNORED = new Set(["bpmn:DataObject", "bpmn:DataObjectReference", "bpmn:DataStoreReference", "bpmn:TextAnnotation", "bpmn:Association", "bpmn:Group"]);

const nameOf = (el: any): string => (el.name?.trim() as string) || el.id;

/** Membaca BPMN XML dan mengembalikan daftar masalah terstruktur (error/warning/info) dengan elementId. */
export async function validateBpmnXml(xml: string): Promise<ValidationIssue[]> {
  let defs: any;
  try {
    ({ rootElement: defs } = await new BpmnModdle().fromXML(xml));
  } catch (e) {
    return [{ level: "error", code: "xmlInvalid", detail: (e as Error).message.split("\n")[0] }];
  }

  const issues: ValidationIssue[] = [];
  const add = (level: IssueLevel, code: IssueCode, el?: any, extra: Partial<ValidationIssue> = {}) =>
    issues.push({ level, code, elementId: el?.id, name: el ? nameOf(el) : undefined, type: el?.$type?.replace("bpmn:", ""), ...extra });

  const processes = (defs.rootElements ?? []).filter((r: any) => r.$type === "bpmn:Process");
  const nodes: any[] = [];
  const flows: any[] = [];
  for (const p of processes) for (const el of p.flowElements ?? []) (el.$type === "bpmn:SequenceFlow" ? flows : nodes).push(el);

  const out = new Map<string, any[]>();
  const inc = new Map<string, any[]>();
  for (const f of flows) {
    if (!f.sourceRef || !f.targetRef) { add("error", "brokenFlow", f); continue; }
    (out.get(f.sourceRef.id) ?? out.set(f.sourceRef.id, []).get(f.sourceRef.id)!).push(f);
    (inc.get(f.targetRef.id) ?? inc.set(f.targetRef.id, []).get(f.targetRef.id)!).push(f);
  }
  const nOut = (n: any) => out.get(n.id)?.length ?? 0;
  const nIn = (n: any) => inc.get(n.id)?.length ?? 0;

  const starts = nodes.filter((n) => n.$type === "bpmn:StartEvent");
  if (starts.length === 0) add("error", "noStart");
  for (const p of processes) {
    const own = (p.flowElements ?? []).filter((n: any) => n.$type === "bpmn:StartEvent");
    if (own.length > 1) add("info", "multipleStart", own[0], { detail: String(own.length) });
  }
  if (!nodes.some((n) => n.$type === "bpmn:EndEvent")) add("error", "noEnd");

  // keterjangkauan dari Start Event
  const reached = new Set<string>(starts.map((s) => s.id));
  const queue = [...reached];
  while (queue.length) for (const f of out.get(queue.shift()!) ?? []) if (!reached.has(f.targetRef.id)) { reached.add(f.targetRef.id); queue.push(f.targetRef.id); }

  for (const n of nodes) {
    if (IGNORED.has(n.$type)) continue;
    if (!SUPPORTED.has(n.$type)) { add("warning", "unsupported", n); continue; }
    if (n.$type === "bpmn:StartEvent") {
      if (nOut(n) === 0) add("error", "startNoOutgoing", n);
      if (nIn(n) > 0) add("warning", "startHasIncoming", n);
      continue;
    }
    if (n.$type === "bpmn:EndEvent") {
      if (nOut(n) === 0 && nIn(n) === 0) add("error", "endNoIncoming", n);
      else if (nIn(n) === 0) add("error", "endNoIncoming", n);
      continue;
    }
    if (nOut(n) === 0) add("error", "noOutgoing", n);
    if (nIn(n) === 0) add("error", "noIncoming", n);
    else if (starts.length && !reached.has(n.id)) add("warning", "unreachable", n);
    if (TASK_TYPES.has(n.$type) && !n.name?.trim()) add("info", "emptyName", n);

    if (n.$type === "bpmn:ExclusiveGateway") {
      const outs = out.get(n.id) ?? [];
      if (n.default && !outs.some((f) => f.id === n.default.id)) add("error", "xorBadDefault", n);
      if (outs.length > 1) {
        if (!outs.some((f) => f.conditionExpression?.body?.trim())) add("info", "xorManual", n);
        else {
          if (!n.default) add("warning", "xorNoDefault", n);
          for (const f of outs) {
            const body: string | undefined = f.conditionExpression?.body?.trim();
            if (!body && n.default?.id !== f.id) add("error", "xorMissingCondition", f, { name: nameOf(n) });
          }
        }
      }
      for (const f of outs) {
        const body: string | undefined = f.conditionExpression?.body?.trim();
        if (body && !parseCondition(body)) add("error", "conditionInvalid", f, { name: nameOf(n), detail: body });
      }
    }
  }

  const order = { error: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => order[a.level] - order[b.level]);
}
