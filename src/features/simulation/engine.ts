import type { CondValue } from "@/features/bpmn/condition";
import { evaluateCondition } from "./evaluate";
import type { EventKind, SimFlow, SimGraph, SimNode, SimNodeType } from "./graph";

export type NodeStatus = "pending" | "running" | "completed" | "skipped" | "error";
export type FlowStatus = "idle" | "taken" | "skipped";
export type EngineErrorCode = "noStart" | "maxSteps" | "noMatch" | "deadEnd" | "unsupportedBranch" | "badCondition" | "deadlock";

export interface DecisionVariable { name: string; kind: "boolean" | "number" | "text"; value?: CondValue }
export interface DecisionBranch { flowId: string; label: string; named: boolean; targetName: string; condition: string; isDefault: boolean }
/** kind "gateway": pilih cabang (manual = tanpa kondisi). kind "message": menunggu pesan yang tidak akan dikirim proses lain. */
export interface DecisionRequest { gatewayId: string; gatewayName: string; kind: "gateway" | "message"; manual: boolean; variables: DecisionVariable[]; branches: DecisionBranch[]; senders?: string[] }
export interface DecisionAnswer { values: Record<string, CondValue>; flowId?: string }
export interface SimOptions { startId?: string; maxSteps?: number }

export type EngineEvent =
  | { type: "enter"; tokenId: number; nodeId: string; nodeName: string; nodeType: SimNodeType; bpmnType: string; eventKind?: EventKind; catching?: boolean; warning?: "unsupported" }
  | { type: "complete"; tokenId: number; nodeId: string; nodeName: string; nodeType: SimNodeType; merged?: number[]; ended?: boolean }
  | { type: "wait"; tokenId: number; nodeId: string; nodeName: string; reason: "join" | "message" }
  | { type: "message"; flowId: string; flowName: string; from: string; to: string; fromName: string; toName: string; external: boolean }
  | { type: "decision"; tokenId: number; request: DecisionRequest }
  | { type: "take"; tokenId: number; flowId: string; flowName: string; from: string; to: string; fromName: string; toName: string; skippedFlows: string[]; skippedNodes: string[] }
  | { type: "finish"; skippedFlows: string[]; skippedNodes: string[] }
  | { type: "error"; code: EngineErrorCode; nodeId?: string; nodeName?: string; detail?: string; max: number };

type TPhase = "enter" | "complete" | "send" | "route" | "depart" | "blocked";
interface Token { id: number; at: string; phase: TPhase; via?: string; sendQ: string[]; block?: "join" | "message"; released?: boolean }
const RUNNABLE: TPhase[] = ["enter", "complete", "send", "route", "depart"];
const label = (n: SimNode) => n.name || n.id;

/**
 * Mesin simulasi banyak token, tanpa DOM. Setiap advance() menghasilkan satu kejadian (token dijalankan bergantian).
 * Mendukung Gateway XOR, Gateway Paralel (pecah/gabung), pecahan implisit dari Task, loop, dan pesan antar-Pool.
 */
export class SimulationEngine {
  nodeStatus: Record<string, NodeStatus> = {};
  flowStatus: Record<string, FlowStatus> = {};
  variables: Record<string, CondValue> = {};
  steps = 0;
  private maxSteps: number;
  private startId: string | null;
  private started = false;
  private tokens: Token[] = [];
  private nextId = 1;
  private joinQ: Record<string, Record<string, number[]>> = {};
  private inbox: Record<string, number> = {};
  private terminal: EngineEvent | null = null;
  private pending: EngineEvent | null = null;
  private pendingToken: Token | null = null;
  private manual = false;

  constructor(private g: SimGraph, opts: SimOptions = {}) {
    this.maxSteps = opts.maxSteps ?? 500;
    this.startId = opts.startId && g.nodes.has(opts.startId) ? opts.startId : g.startId;
    g.nodes.forEach((n) => (this.nodeStatus[n.id] = "pending"));
    g.flows.forEach((f) => (this.flowStatus[f.id] = "idle"));
    g.messages.forEach((m) => (this.flowStatus[m.id] = "idle"));
  }

  get isFinished() { return this.terminal !== null; }
  private node = (t: Token) => this.g.nodes.get(t.at)!;
  private spawn(at: string, via?: string): Token { const t: Token = { id: this.nextId++, at, phase: "enter", via, sendQ: [] }; this.tokens.push(t); return t; }
  private drop(id: number) { this.tokens = this.tokens.filter((x) => x.id !== id); }
  private waitsForMessage = (n: SimNode) => n.msgIn.length > 0 && ((n.type === "event" && n.catching === true) || n.bpmnType === "ReceiveTask");

  advance(answer?: DecisionAnswer): EngineEvent {
    if (this.terminal) return this.terminal;
    if (!this.started) {
      this.started = true;
      if (!this.startId) return this.fail("noStart");
      this.spawn(this.startId);
    }
    if (this.pending) return answer ? this.answer(answer) : this.pending;
    const t = this.tokens.find((x) => RUNNABLE.includes(x.phase));
    if (!t) return this.idle();
    switch (t.phase) {
      case "enter": return this.onEnter(t);
      case "complete": return this.onComplete(t);
      case "send": return this.onSend(t);
      case "route": return this.onRoute(t);
      default: return this.depart(t, this.g.flows.get(t.via!)!);
    }
  }

  private onEnter(t: Token): EngineEvent {
    if (++this.steps > this.maxSteps) return this.fail("maxSteps");
    const n = this.node(t);
    this.nodeStatus[n.id] = "running";
    if (n.type === "and" && n.incoming.length > 1 && t.via) ((this.joinQ[n.id] ??= {})[t.via] ??= []).push(t.id);
    t.phase = "complete";
    return { type: "enter", tokenId: t.id, nodeId: n.id, nodeName: label(n), nodeType: n.type, bpmnType: n.bpmnType, eventKind: n.eventKind, catching: n.catching, warning: n.type === "other" ? "unsupported" : undefined };
  }

  private onComplete(t: Token): EngineEvent {
    const n = this.node(t);
    let merged: number[] | undefined;
    if (n.type === "and" && n.incoming.length > 1) {
      const q = this.joinQ[n.id] ?? {};
      if (!n.incoming.every((f) => (q[f]?.length ?? 0) > 0)) {
        t.phase = "blocked"; t.block = "join";
        return { type: "wait", tokenId: t.id, nodeId: n.id, nodeName: label(n), reason: "join" };
      }
      merged = [];
      for (const f of n.incoming) { const id = q[f].shift()!; if (id !== t.id) merged.push(id); else { /* token ini sendiri */ } }
      for (const f of n.incoming) q[f] = q[f].filter((id) => id !== t.id);
      merged.forEach((id) => this.drop(id));
    }
    if (this.waitsForMessage(n) && !t.released) {
      if ((this.inbox[n.id] ?? 0) > 0) this.inbox[n.id]--;
      else { t.phase = "blocked"; t.block = "message"; return { type: "wait", tokenId: t.id, nodeId: n.id, nodeName: label(n), reason: "message" }; }
    }
    t.released = false;
    this.nodeStatus[n.id] = "completed";
    t.sendQ = [...n.msgOut];
    const ended = n.type === "end";
    if (t.sendQ.length) t.phase = "send";
    else if (ended) this.drop(t.id);
    else t.phase = "route";
    return { type: "complete", tokenId: t.id, nodeId: n.id, nodeName: label(n), nodeType: n.type, merged: merged?.length ? merged : undefined, ended: ended || undefined };
  }

  private onSend(t: Token): EngineEvent {
    const m = this.g.messages.get(t.sendQ.shift()!)!;
    if (!t.sendQ.length) { if (this.node(t).type === "end") this.drop(t.id); else t.phase = "route"; }
    this.flowStatus[m.id] = "taken";
    const target = this.g.nodes.get(m.target);
    if (target?.type === "start") this.spawn(target.id);
    else if (target) {
      const w = this.tokens.find((x) => x.block === "message" && x.at === target.id);
      if (w) { w.block = undefined; w.released = true; w.phase = "complete"; }
      else this.inbox[target.id] = (this.inbox[target.id] ?? 0) + 1;
    }
    return { type: "message", flowId: m.id, flowName: m.name, from: m.source, to: m.target, fromName: m.fromName, toName: m.toName, external: !target };
  }

  private onRoute(t: Token): EngineEvent {
    const n = this.node(t);
    const outs = n.outgoing.map((id) => this.g.flows.get(id)!);
    if (outs.length === 0) return this.fail("deadEnd", n);
    if (outs.length === 1) return this.depart(t, outs[0]);
    if (n.type !== "xor") {
      if (n.type === "other") return this.fail("unsupportedBranch", n);
      for (const o of outs.slice(1)) { const c = this.spawn(n.id, o.id); c.phase = "depart"; } // pecah paralel: satu token per alur keluar
      return this.depart(t, outs[0]);
    }

    this.manual = outs.every((f) => !f.conditionRaw);
    const vars = new Map<string, DecisionVariable>();
    for (const f of outs) {
      const c = f.condition;
      if (!c || vars.has(c.variable)) continue;
      vars.set(c.variable, { name: c.variable, kind: typeof c.value === "boolean" ? "boolean" : typeof c.value === "number" ? "number" : "text", value: this.variables[c.variable] });
    }
    this.pendingToken = t;
    if (!this.manual && vars.size === 0) return this.resolve({ values: {} });
    t.phase = "blocked";
    const request: DecisionRequest = {
      gatewayId: n.id, gatewayName: label(n), kind: "gateway", manual: this.manual, variables: [...vars.values()],
      branches: outs.map((f) => {
        const target = label(this.g.nodes.get(f.target)!);
        return { flowId: f.id, label: f.name || `→ ${target}`, named: !!f.name, targetName: target, condition: f.conditionRaw, isDefault: f.isDefault };
      }),
    };
    return (this.pending = { type: "decision", tokenId: t.id, request });
  }

  private answer(a: DecisionAnswer): EngineEvent {
    const t = this.pendingToken!;
    if (this.pending!.type === "decision" && this.pending!.request.kind === "message") {
      t.block = undefined; t.released = true; t.phase = "complete";
      this.pending = null; this.pendingToken = null;
      return this.advance();
    }
    return this.resolve(a);
  }

  private resolve(a: DecisionAnswer): EngineEvent {
    const t = this.pendingToken!;
    const n = this.node(t);
    const outs = n.outgoing.map((id) => this.g.flows.get(id)!);
    let chosen: SimFlow | undefined;
    if (this.manual) {
      chosen = outs.find((f) => f.id === a.flowId);
      if (!chosen) return this.pending!;
    } else {
      Object.assign(this.variables, a.values);
      const bad = outs.find((f) => !f.isDefault && f.conditionRaw && !f.condition);
      if (bad) return this.fail("badCondition", n, bad.conditionRaw);
      chosen = outs.find((f) => !f.isDefault && f.condition && evaluateCondition(f.condition, this.variables)) ?? outs.find((f) => f.isDefault);
      if (!chosen) return this.fail("noMatch", n);
    }
    this.pending = null; this.pendingToken = null;
    return this.depart(t, chosen, outs);
  }

  private depart(t: Token, f: SimFlow, outs: SimFlow[] = [f]): EngineEvent {
    this.flowStatus[f.id] = "taken";
    const sf: string[] = [], sn: string[] = [];
    for (const o of outs) if (o.id !== f.id) this.skip(o, sf, sn);
    const from = this.node(t), to = this.g.nodes.get(f.target)!;
    t.at = to.id; t.via = f.id; t.phase = "enter";
    return { type: "take", tokenId: t.id, flowId: f.id, flowName: f.name, from: from.id, to: to.id, fromName: label(from), toName: label(to), skippedFlows: sf, skippedNodes: sn };
  }

  /** Tidak ada token yang bisa jalan: selesai, atau menunggu pesan, atau macet. */
  private idle(): EngineEvent {
    if (this.tokens.length === 0) {
      const skippedNodes: string[] = [], skippedFlows: string[] = [];
      for (const id in this.nodeStatus) if (this.nodeStatus[id] === "pending") { this.nodeStatus[id] = "skipped"; skippedNodes.push(id); }
      for (const id in this.flowStatus) if (this.flowStatus[id] === "idle") { this.flowStatus[id] = "skipped"; skippedFlows.push(id); }
      return (this.terminal = { type: "finish", skippedFlows, skippedNodes });
    }
    const w = this.tokens.find((x) => x.block === "message");
    if (w) {
      const n = this.node(w);
      this.pendingToken = w;
      return (this.pending = { type: "decision", tokenId: w.id, request: { gatewayId: n.id, gatewayName: label(n), kind: "message", manual: false, variables: [], branches: [], senders: n.msgIn.map((id) => this.g.messages.get(id)!.fromName) } });
    }
    return this.fail("deadlock", this.node(this.tokens[0]));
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
    this.tokens = [];
    return (this.terminal = { type: "error", code, nodeId: n?.id, nodeName: n && label(n), detail, max: this.maxSteps });
  }
}
