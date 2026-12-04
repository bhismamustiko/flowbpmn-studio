import type { DecisionAnswer, DecisionRequest, EngineEvent, SimulationEngine } from "./engine";

export type RunnerStatus = "running" | "waiting" | "completed" | "error";

/** Penghubung ke tampilan. Mesin tidak tahu apa pun tentang bpmn-js. */
export interface SimView {
  onEvent(ev: EngineEvent): void;
  moveToken(flowId: string, progress: number, tokenId?: number): void;
  moveMessage?(flowId: string, progress: number): void;
  askDecision(req: DecisionRequest): Promise<DecisionAnswer>;
  onStatus(s: RunnerStatus): void;
}
export interface Clock { now(): number; frame(cb: () => void): void }
export const realClock: Clock = { now: () => performance.now(), frame: (cb) => { requestAnimationFrame(() => cb()); } };
export const TIMING = { task: 900, node: 300, after: 120, flow: 700 };

export class SimulationRunner {
  speed = 1;
  paused = false;
  cancelled = false;
  private cancelSignal: Promise<"cancel">;
  private fireCancel!: () => void;

  constructor(private engine: SimulationEngine, private view: SimView, private clock: Clock = realClock) {
    this.cancelSignal = new Promise((r) => (this.fireCancel = () => r("cancel")));
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; }
  cancel() { this.cancelled = true; this.fireCancel(); }

  /** Menunggu `ms` milidetik waktu simulasi (dipengaruhi kecepatan, berhenti saat dijeda). */
  private wait(ms: number, onProgress?: (p: number) => void): Promise<void> {
    return new Promise((resolve) => {
      let elapsed = 0;
      let last = this.clock.now();
      const tick = () => {
        if (this.cancelled) return resolve();
        const now = this.clock.now();
        const dt = Math.min(now - last, 100);
        last = now;
        if (!this.paused) elapsed += dt * this.speed;
        const p = Math.min(1, elapsed / ms);
        onProgress?.(p);
        if (p >= 1) return resolve();
        this.clock.frame(tick);
      };
      this.clock.frame(tick);
    });
  }

  async run(): Promise<void> {
    this.view.onStatus("running");
    let ev = this.engine.advance();
    while (!this.cancelled) {
      this.view.onEvent(ev);
      switch (ev.type) {
        case "enter": await this.wait(ev.nodeType === "task" ? TIMING.task : TIMING.node); break;
        case "complete": await this.wait(TIMING.after); break;
        case "take": { const id = ev.flowId, tok = ev.tokenId; await this.wait(TIMING.flow, (p) => this.view.moveToken(id, p, tok)); break; }
        case "wait": await this.wait(TIMING.after); break;
        case "message": { const id = ev.flowId; await this.wait(TIMING.flow, (p) => this.view.moveMessage?.(id, p)); break; }
        case "decision": {
          this.view.onStatus("waiting");
          const answer = await Promise.race([this.view.askDecision(ev.request), this.cancelSignal]);
          if (answer === "cancel" || this.cancelled) return;
          this.view.onStatus("running");
          ev = this.engine.advance(answer);
          continue;
        }
        case "finish": this.view.onStatus("completed"); return;
        case "error": this.view.onStatus("error"); return;
      }
      if (this.cancelled) return;
      ev = this.engine.advance();
    }
  }
}
