import type { CondValue } from "@/features/bpmn/condition";
import { evaluateCondition } from "./evaluate";
import type { EventKind, SimFlow, SimGraph, SimNode, SimNodeType } from "./graph";

export type NodeStatus = "pending" | "running" | "completed" | "skipped" | "error";
export type FlowStatus = "idle" | "taken" | "skipped";
export type EngineErrorCode = "noStart" | "maxSteps" | "noMatch" | "deadEnd" | "unsupportedBranch" | "badCondition";

export interface DecisionVariable { name: string; kind: "boolean" | "number" | "text"; value?: CondValue }
export interface DecisionBranch { flowId: string; label: string; named: boolean; targetName: string; condition: string; isDefault: boolean }
/** manual = gateway tanpa kondisi sama sekali: pengguna memilih cabang. */
export interface DecisionRequest { gatewayId: string; gatewayName: string; manual: boolean; variables: DecisionVariable[]; branches: DecisionBranch[] }
export interface DecisionAnswer { values: Record<string, CondValue>; flowId?: string }
export interface SimOptions { startId?: string; maxSteps?: number }

export type EngineEvent =
  | { type: "enter"; nodeId: string; nodeName: string; nodeType: SimNodeType; bpmnType: string; eventKind?: EventKind; catching?: boolean; warning?: "unsupported" }
  | { type: "complete"; nodeId: string; nodeName: string; nodeType: SimNodeType }
  | { type: "decision"; request: DecisionRequest }
  | { type: "take"; flowId: string; flowName: string; from: string; to: string; fromName: string; toName: string; skippedFlows: string[]; skippedNodes: string[] }
  | { type: "finish"; skippedFlows: string[]; skippedNodes: string[] }
  | { type: "error"; code: EngineErrorCode; nodeId?: string; nodeName?: string; detail?: string; max: number };

type Phase = "start" | "enter" | "complete" | "finish" | "route" | "waiting" | "done";
const label = (n: SimNode) => n.name || n.id;

/** Mesin simulasi: satu token, tanpa DOM. Dipanggil berulang lewat advance(); setiap panggilan menghasilkan satu kejadian. */
export class SimulationEngine {
  nodeStatus: Record<string, NodeStatus> = {};
  flowStatus: Record<string, FlowStatus> = {};
  variables: Record<string, CondValue> = {};
  steps = 0;
  private phase: Phase = "start";
  private at = "";
  private maxSteps: number;
  private startId: string | null;
  private manual = false;
  private terminal: EngineEvent | null = null;
  private pending: EngineEvent | null = null;

  constructor(private g: SimGraph, opts: SimOptions = {}) {
    this.maxSteps = opts.maxSteps ?? 500;
    this.startId = opts.startId && g.nodes.has(opts.startId) ? opts.startId : g.startId;
    g.nodes.forEach((n) => (this.nodeStatus[n.id] = "pending"));
    g.flows.forEach((f) => (this.flowStatus[f.id] = "idle"));
  }

  get isFinished() { return this.phase === "done"; }
  private node = () => this.g.nodes.get(this.at)!;

  advance(answer?: DecisionAnswer): EngineEvent {
    switch (this.phase) {
      case "done": return this.terminal!;
      case "start":
        if (!this.startId) return this.fail("noStart");
        this.at = this.startId;
        this.phase = "enter";
        return this.advance();
      case "enter": {
        if (++this.steps > this.maxSteps) return this.fail("maxSteps");
        const n = this.node();
        this.nodeStatus[n.id] = "running";
        this.phase = "complete";
        return { type: "enter", nodeId: n.id, nodeName: label(n), nodeType: n.type, bpmnType: n.bpmnType, eventKind: n.eventKind, catching: n.catching, warning: n.type === "other" ? "unsupported" : undefined };
      }
      case "complete": {
        const n = this.node();
        this.nodeStatus[n.id] = "completed";
        this.phase = n.type === "end" ? "finish" : "route";
        return { type: "complete", nodeId: n.id, nodeName: label(n), nodeType: n.type };
      }
      case "finish": {
        const skippedNodes: string[] = [], skippedFlows: string[] = [];
        for (const id in this.nodeStatus) if (this.nodeStatus[id] === "pending") { this.nodeStatus[id] = "skipped"; skippedNodes.push(id); }
        for (const id in this.flowStatus) if (this.flowStatus[id] === "idle") { this.flowStatus[id] = "skipped"; skippedFlows.push(id); }
        this.phase = "done";
        return (this.terminal = { type: "finish", skippedFlows, skippedNodes });
      }
      case "route": return this.route();
      case "waiting": return answer ? this.resolve(answer) : this.pending!;
    }
  }

  private route(): EngineEvent {
    const n = this.node();
    const outs = n.outgoing.map((id) => this.g.flows.get(id)!);
    if (outs.length === 0) return this.fail("deadEnd", n);
    if (outs.length === 1) return this.take(outs[0], outs);
    if (n.type !== "xor") return this.fail("unsupportedBranch", n);

    this.manual = outs.every((f) => !f.conditionRaw);
    const vars = new Map<string, DecisionVariable>();
    for (const f of outs) {
      const c = f.condition;
      if (!c || vars.has(c.variable)) continue;
      const kind = typeof c.value === "boolean" ? "boolean" : typeof c.value === "number" ? "number" : "text";
      vars.set(c.variable, { name: c.variable, kind, value: this.variables[c.variable] });
    }
    if (!this.manual && vars.size === 0) return this.resolve({ values: {} });
    this.phase = "waiting";
    const request: DecisionRequest = {
      gatewayId: n.id, gatewayName: label(n), manual: this.manual, variables: [...vars.values()],
      branches: outs.map((f) => {
        const target = label(this.g.nodes.get(f.target)!);
        return { flowId: f.id, label: f.name || `→ ${target}`, named: !!f.name, targetName: target, condition: f.conditionRaw, isDefault: f.isDefault };
      }),
    };
    return (this.pending = { type: "decision", request });
  }

  private resolve(answer: DecisionAnswer): EngineEvent {
    const n = this.node();
    const outs = n.outgoing.map((id) => this.g.flows.get(id)!);
    if (this.manual) {
      const picked = outs.find((f) => f.id === answer.flowId);
      return picked ? this.take(picked, outs) : this.pending!;
    }
    Object.assign(this.variables, answer.values);
    const bad = outs.find((f) => !f.isDefault && f.conditionRaw && !f.condition);
    if (bad) return this.fail("badCondition", n, bad.conditionRaw);
    const chosen =
      outs.find((f) => !f.isDefault && f.condition && evaluateCondition(f.condition, this.variables)) ?? outs.find((f) => f.isDefault);
    if (!chosen) return this.fail("noMatch", n);
    return this.take(chosen, outs);
  }

  private take(f: SimFlow, outs: SimFlow[]): EngineEvent {
    this.flowStatus[f.id] = "taken";
    const skippedFlows: string[] = [], skippedNodes: string[] = [];
    for (const o of outs) if (o.id !== f.id) this.skip(o, skippedFlows, skippedNodes);
    const from = this.node(), to = this.g.nodes.get(f.target)!;
    this.at = to.id;
    this.phase = "enter";
    return { type: "take", flowId: f.id, flowName: f.name, from: from.id, to: to.id, fromName: label(from), toName: label(to), skippedFlows, skippedNodes };
  }

  /** Menandai alur yang tidak dipilih sebagai skipped; node ikut skipped jika semua alur masuknya skipped. */
  private skip(f: SimFlow, fl: string[], nl: string[]) {
    if (this.flowStatus[f.id] !== "idle") return;
    this.flowStatus[f.id] = "skipped";
    fl.push(f.id);
    const t = this.g.nodes.get(f.target)!;
    if (this.nodeStatus[t.id] !== "pending" || !t.incoming.every((id) => this.flowStatus[id] === "skipped")) return;
    this.nodeStatus[t.id] = "skipped";
    nl.push(t.id);
    t.outgoing.forEach((id) => this.skip(this.g.flows.get(id)!, fl, nl));
  }

  private fail(code: EngineErrorCode, n?: SimNode, detail?: string): EngineEvent {
    if (n) this.nodeStatus[n.id] = "error";
    this.phase = "done";
    return (this.terminal = { type: "error", code, nodeId: n?.id, nodeName: n && label(n), detail, max: this.maxSteps });
  }
}
