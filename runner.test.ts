import { describe, it, expect } from "vitest";
import type { CondValue } from "@/features/bpmn/condition";
import type { DecisionRequest, EngineEvent } from "@/features/simulation/engine";
import { SimulationEngine } from "@/features/simulation/engine";
import { buildGraph } from "@/features/simulation/graph";
import { SimulationRunner, type Clock, type RunnerStatus, type SimView } from "@/features/simulation/runner";
import { LINEAR, LOOP, XOR } from "./helpers";

const fakeClock = (): Clock => { let t = 0; return { now: () => (t += 1000), frame: (cb) => { setTimeout(cb, 0); } }; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function makeView(answers: Record<string, CondValue>[] = [], never = false) {
  const log: { events: EngineEvent[]; status: RunnerStatus[]; moves: [string, number][]; asked: DecisionRequest[] } = { events: [], status: [], moves: [], asked: [] };
  const view: SimView = {
    onEvent: (e) => log.events.push(e),
    moveToken: (id, p) => log.moves.push([id, p]),
    onStatus: (s) => log.status.push(s),
    askDecision: (req) => { log.asked.push(req); return never ? new Promise(() => {}) : Promise.resolve({ values: answers.shift() ?? {} }); },
  };
  return { log, view };
}
async function setup(xml: string, view: SimView, speed = 1000) {
  const runner = new SimulationRunner(new SimulationEngine(await buildGraph(xml)), view, fakeClock());
  runner.speed = speed;
  return runner;
}

describe("runner simulasi", () => {
  it("menjalankan alur linear sampai selesai dan menggerakkan token tiap alur sampai 100%", async () => {
    const { log, view } = makeView();
    await (await setup(LINEAR, view)).run();
    expect(log.status).toEqual(["running", "completed"]);
    expect(log.events.filter((e) => e.type === "enter").map((e) => (e as { nodeId: string }).nodeId)).toEqual(["S", "T", "E"]);
    for (const f of ["f1", "f2"]) expect(Math.max(...log.moves.filter(([id]) => id === f).map(([, p]) => p))).toBe(1);
  });

  it("berhenti menunggu jawaban di gateway, lalu mengikuti cabang yang cocok", async () => {
    const { log, view } = makeView([{ x: true }]);
    await (await setup(XOR, view)).run();
    expect(log.status).toEqual(["running", "waiting", "running", "completed"]);
    expect(log.asked).toHaveLength(1);
    expect(log.events.some((e) => e.type === "enter" && e.nodeId === "A")).toBe(true);
    expect(log.events.some((e) => e.type === "enter" && e.nodeId === "B")).toBe(false);
  });

  it("loop dengan tiga jawaban berakhir selesai", async () => {
    const { log, view } = makeView([{ lengkap: false }, { lengkap: false }, { lengkap: true }]);
    await (await setup(LOOP, view)).run();
    expect(log.asked).toHaveLength(3);
    expect(log.status.at(-1)).toBe("completed");
  });

  it("Jeda menahan simulasi dan Lanjutkan meneruskannya", async () => {
    const { log, view } = makeView();
    const runner = await setup(LINEAR, view);
    runner.pause();
    const done = runner.run();
    await sleep(40);
    expect(log.events).toHaveLength(1);
    expect(log.status).toEqual(["running"]);
    runner.resume();
    await done;
    expect(log.status.at(-1)).toBe("completed");
  });

  it("Reset saat menunggu jawaban menghentikan simulasi tanpa menyelesaikannya", async () => {
    const { log, view } = makeView([], true);
    const runner = await setup(XOR, view);
    const done = runner.run();
    await sleep(60);
    expect(log.asked).toHaveLength(1);
    runner.cancel();
    await done;
    expect(log.status).toEqual(["running", "waiting"]);
  });

  it("Reset di tengah animasi menghentikan kejadian berikutnya", async () => {
    const { log, view } = makeView();
    const runner = await setup(LINEAR, view, 1);
    const done = runner.run();
    await sleep(10);
    runner.cancel();
    await done;
    expect(log.status).toEqual(["running"]);
    expect(log.events.length).toBeLessThan(9);
  });

  it("simulasi yang error melapor status error", async () => {
    const { log, view } = makeView([{ x: false }]);
    const runner = await setup(LOOP.replace('default="f4"', ""), view);
    await runner.run();
    expect(log.status.at(-1)).toBe("error");
  });
});

describe("runner: gateway tanpa kondisi", () => {
  it("meminta pilihan cabang manual lalu mengikuti cabang yang dipilih", async () => {
    const xml = (await import("./helpers")).wrap(
      `<bpmn:startEvent id="S"/><bpmn:exclusiveGateway id="G" name="Status?"/><bpmn:task id="A" name="A"/><bpmn:task id="B" name="B"/><bpmn:endEvent id="E"/>` +
      `<bpmn:sequenceFlow id="f1" sourceRef="S" targetRef="G"/><bpmn:sequenceFlow id="f2" name="Ya" sourceRef="G" targetRef="A"/><bpmn:sequenceFlow id="f3" name="Tidak" sourceRef="G" targetRef="B"/>` +
      `<bpmn:sequenceFlow id="f4" sourceRef="A" targetRef="E"/><bpmn:sequenceFlow id="f5" sourceRef="B" targetRef="E"/>`,
    );
    const log: { events: EngineEvent[]; asked: DecisionRequest[] } = { events: [], asked: [] };
    const view: SimView = {
      onEvent: (e) => log.events.push(e), moveToken: () => {}, onStatus: () => {},
      askDecision: async (req) => { log.asked.push(req); return { values: {}, flowId: "f3" }; },
    };
    await (await setup(xml, view)).run();
    expect(log.asked[0].manual).toBe(true);
    expect(log.events.some((e) => e.type === "enter" && e.nodeId === "B")).toBe(true);
    expect(log.events.some((e) => e.type === "enter" && e.nodeId === "A")).toBe(false);
    expect(log.events.at(-1)?.type).toBe("finish");
  });
});
