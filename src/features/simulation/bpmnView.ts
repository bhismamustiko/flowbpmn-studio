/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CondValue } from "@/features/bpmn/condition";
import type { DecisionRequest, EngineEvent } from "./engine";
import { pointAt } from "./geometry";
import type { RunnerStatus, SimView } from "./runner";

interface Hooks {
  onEvent: (ev: EngineEvent) => void;
  ask: (req: DecisionRequest) => Promise<Record<string, CondValue>>;
  status: (s: RunnerStatus) => void;
}

/** Menggambar status simulasi dan token pada kanvas bpmn-js. Tidak mengubah isi diagram. */
export class BpmnSimView implements SimView {
  private marks = new Map<string, string>();
  private token: SVGCircleElement;

  constructor(private m: any, private hooks: Hooks) {
    const layer: SVGElement = m.get("canvas").getLayer("simulation", 1000);
    this.token = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    this.token.setAttribute("r", "10");
    this.token.setAttribute("fill", "#f59e0b");
    this.token.setAttribute("stroke", "#14213d");
    this.token.setAttribute("stroke-width", "2.5");
    this.token.setAttribute("pointer-events", "none");
    this.token.style.visibility = "hidden";
    layer.appendChild(this.token);
  }

  private mark(id: string, cls: string) {
    const canvas = this.m.get("canvas");
    try {
      const old = this.marks.get(id);
      if (old) canvas.removeMarker(id, old);
      canvas.addMarker(id, cls);
      this.marks.set(id, cls);
    } catch { /* elemen sudah tidak ada */ }
  }
  private place(p: { x: number; y: number } | null) {
    if (!p) return;
    this.token.setAttribute("cx", String(p.x));
    this.token.setAttribute("cy", String(p.y));
    this.token.style.visibility = "visible";
  }
  private atNode(id: string) {
    const el = this.m.get("elementRegistry").get(id);
    if (el) this.place({ x: el.x + el.width / 2, y: el.y + el.height / 2 });
  }

  onEvent(ev: EngineEvent) {
    this.hooks.onEvent(ev);
    switch (ev.type) {
      case "enter": this.mark(ev.nodeId, "sim-running"); this.atNode(ev.nodeId); break;
      case "complete": this.mark(ev.nodeId, "sim-completed"); break;
      case "decision": this.atNode(ev.request.gatewayId); break;
      case "take":
        this.mark(ev.flowId, "sim-flow-taken");
        ev.skippedFlows.forEach((id) => this.mark(id, "sim-flow-skipped"));
        ev.skippedNodes.forEach((id) => this.mark(id, "sim-skipped"));
        break;
      case "finish":
        ev.skippedFlows.forEach((id) => this.mark(id, "sim-flow-skipped"));
        ev.skippedNodes.forEach((id) => this.mark(id, "sim-skipped"));
        this.token.style.visibility = "hidden";
        break;
      case "error":
        if (ev.nodeId) this.mark(ev.nodeId, "sim-error");
        this.token.style.visibility = "hidden";
        break;
    }
  }
  moveToken(flowId: string, progress: number) {
    const el = this.m.get("elementRegistry").get(flowId);
    if (el?.waypoints) this.place(pointAt(el.waypoints, progress));
  }
  askDecision(req: DecisionRequest) { return this.hooks.ask(req); }
  onStatus(s: RunnerStatus) { this.hooks.status(s); }

  /** Membersihkan semua penanda dan token dari kanvas. */
  clear() {
    try {
      const canvas = this.m.get("canvas");
      for (const [id, cls] of this.marks) { try { canvas.removeMarker(id, cls); } catch {} }
    } catch { /* modeler sudah dihancurkan */ }
    this.marks.clear();
    this.token.remove();
  }
}
