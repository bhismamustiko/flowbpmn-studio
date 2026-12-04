/* eslint-disable @typescript-eslint/no-explicit-any */
import type { DecisionAnswer, DecisionRequest, EngineEvent } from "./engine";
import { pointAt } from "./geometry";
import type { RunnerStatus, SimView } from "./runner";

interface Hooks {
  onEvent: (ev: EngineEvent) => void;
  ask: (req: DecisionRequest) => Promise<DecisionAnswer>;
  status: (s: RunnerStatus) => void;
}
type Pt = { x: number; y: number } | null;

/** Menggambar status simulasi, banyak token, dan pesan pada kanvas bpmn-js. Tidak mengubah isi diagram. */
export class BpmnSimView implements SimView {
  private marks = new Map<string, string>();
  private layer: SVGElement;
  private tokens = new Map<number, SVGCircleElement>();
  private envelope: SVGCircleElement;

  constructor(private m: any, private hooks: Hooks) {
    this.layer = m.get("canvas").getLayer("simulation", 1000);
    this.envelope = this.circle("#38bdf8", 7);
  }

  private circle(fill: string, r: number) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    el.setAttribute("r", String(r));
    el.setAttribute("fill", fill);
    el.setAttribute("stroke", "#14213d");
    el.setAttribute("stroke-width", "2.5");
    el.setAttribute("pointer-events", "none");
    el.style.visibility = "hidden";
    this.layer.appendChild(el);
    return el;
  }
  private tok(id: number) {
    let el = this.tokens.get(id);
    if (!el) { el = this.circle("#f59e0b", 10); this.tokens.set(id, el); }
    return el;
  }
  private put(el: SVGCircleElement, p: Pt) {
    if (!p) return;
    el.setAttribute("cx", String(p.x));
    el.setAttribute("cy", String(p.y));
    el.style.visibility = "visible";
  }
  private center(nodeId: string): Pt {
    const el = this.m.get("elementRegistry").get(nodeId);
    return el ? { x: el.x + el.width / 2, y: el.y + el.height / 2 } : null;
  }
  private drop(id: number) { this.tokens.get(id)?.remove(); this.tokens.delete(id); }
  private dropAll() { [...this.tokens.keys()].forEach((id) => this.drop(id)); this.envelope.style.visibility = "hidden"; }
  private mark(id: string, cls: string) {
    const canvas = this.m.get("canvas");
    try {
      const old = this.marks.get(id);
      if (old) canvas.removeMarker(id, old);
      canvas.addMarker(id, cls);
      this.marks.set(id, cls);
    } catch { /* elemen sudah tidak ada */ }
  }

  onEvent(ev: EngineEvent) {
    this.hooks.onEvent(ev);
    switch (ev.type) {
      case "enter": this.mark(ev.nodeId, "sim-running"); this.put(this.tok(ev.tokenId), this.center(ev.nodeId)); break;
      case "wait": this.put(this.tok(ev.tokenId), this.center(ev.nodeId)); break;
      case "complete":
        this.mark(ev.nodeId, "sim-completed");
        ev.merged?.forEach((id) => this.drop(id));
        if (ev.ended) this.drop(ev.tokenId);
        break;
      case "decision": this.put(this.tok(ev.tokenId), this.center(ev.request.gatewayId)); break;
      case "take":
        this.mark(ev.flowId, "sim-flow-taken");
        ev.skippedFlows.forEach((id) => this.mark(id, "sim-flow-skipped"));
        ev.skippedNodes.forEach((id) => this.mark(id, "sim-skipped"));
        break;
      case "message": this.mark(ev.flowId, "sim-flow-taken"); break;
      case "finish":
        ev.skippedFlows.forEach((id) => this.mark(id, "sim-flow-skipped"));
        ev.skippedNodes.forEach((id) => this.mark(id, "sim-skipped"));
        this.dropAll();
        break;
      case "error":
        if (ev.nodeId) this.mark(ev.nodeId, "sim-error");
        this.dropAll();
        break;
    }
  }
  moveToken(flowId: string, progress: number, tokenId = 0) {
    const el = this.m.get("elementRegistry").get(flowId);
    if (el?.waypoints) this.put(this.tok(tokenId), pointAt(el.waypoints, progress));
  }
  moveMessage(flowId: string, progress: number) {
    const el = this.m.get("elementRegistry").get(flowId);
    if (!el?.waypoints) return;
    if (progress >= 1) this.envelope.style.visibility = "hidden";
    else this.put(this.envelope, pointAt(el.waypoints, progress));
  }
  askDecision(req: DecisionRequest) { return this.hooks.ask(req); }
  onStatus(s: RunnerStatus) { this.hooks.status(s); }

  /** Membersihkan semua penanda, token, dan pesan dari kanvas. */
  clear() {
    try {
      const canvas = this.m.get("canvas");
      for (const [id, cls] of this.marks) { try { canvas.removeMarker(id, cls); } catch {} }
    } catch { /* modeler sudah dihancurkan */ }
    this.marks.clear();
    this.dropAll();
    this.envelope.remove();
  }
}
