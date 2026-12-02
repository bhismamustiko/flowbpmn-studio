import { describe, it, expect } from "vitest";
import type { CondValue } from "@/features/bpmn/condition";
import { evaluateCondition } from "@/features/simulation/evaluate";
import { buildGraph } from "@/features/simulation/graph";
import { SimulationEngine, type EngineEvent } from "@/features/simulation/engine";
import { pointAt } from "@/features/simulation/geometry";
import { LINEAR, LOOP, XOR, flow, wrap } from "./helpers";

type Answers = Record<string, CondValue>[];
/** Menjalankan mesin sampai selesai; jawaban keputusan diambil berurutan dari `answers`. */
async function run(xml: string, answers: Answers = [], max = 500) {
  const engine = new SimulationEngine(await buildGraph(xml), max);
  const events: EngineEvent[] = [];
  const asked: EngineEvent[] = [];
  let ev = engine.advance();
  for (let i = 0; i < 2000; i++) {
    events.push(ev);
    if (ev.type === "finish" || ev.type === "error") break;
    if (ev.type === "decision") { asked.push(ev); ev = engine.advance(answers.shift() ?? {}); continue; }
    ev = engine.advance();
  }
  return { engine, events, asked };
}
const trace = (evs: EngineEvent[]) => evs.map((e) => (e.type === "enter" ? `enter:${e.nodeId}` : e.type === "take" ? `take:${e.flowId}` : e.type === "complete" ? `done:${e.nodeId}` : e.type));

describe("mesin simulasi", () => {
  it("alur linear berjalan berurutan sesuai Sequence Flow", async () => {
    const { events, engine } = await run(LINEAR);
    expect(trace(events)).toEqual(["enter:S", "done:S", "take:f1", "enter:T", "done:T", "take:f2", "enter:E", "done:E", "finish"]);
    expect(engine.nodeStatus).toEqual({ S: "completed", T: "completed", E: "completed" });
  });

  it("XOR: kondisi benar memilih cabang bersyarat, cabang lain skipped", async () => {
    const { events, engine, asked } = await run(XOR, [{ x: true }]);
    expect(asked).toHaveLength(1);
    expect(trace(events)).toContain("enter:A");
    expect(trace(events)).not.toContain("enter:B");
    expect(engine.nodeStatus).toMatchObject({ A: "completed", B: "skipped", E: "completed" });
    expect(engine.flowStatus).toMatchObject({ f2: "taken", f3: "skipped", f5: "skipped" });
  });

  it("XOR: kondisi salah jatuh ke jalur default", async () => {
    const { events, engine } = await run(XOR, [{ x: false }]);
    expect(trace(events)).toContain("enter:B");
    expect(engine.nodeStatus.A).toBe("skipped");
  });

  it("permintaan keputusan memuat variabel bertipe dan daftar cabang", async () => {
    const { asked } = await run(XOR, [{ x: true }]);
    const req = (asked[0] as Extract<EngineEvent, { type: "decision" }>).request;
    expect(req.gatewayName).toBe("Cek");
    expect(req.variables).toEqual([{ name: "x", kind: "boolean", value: undefined }]);
    expect(req.branches.map((b) => [b.flowId, b.isDefault])).toEqual([["f2", false], ["f3", true]]);
  });

  it("loop: bertanya tiap kali, mengingat jawaban sebelumnya, lalu keluar", async () => {
    const { events, asked, engine } = await run(LOOP, [{ lengkap: false }, { lengkap: false }, { lengkap: true }]);
    expect(asked).toHaveLength(3);
    const reqs = asked.map((a) => (a as Extract<EngineEvent, { type: "decision" }>).request.variables[0].value);
    expect(reqs).toEqual([undefined, false, false]);
    expect(trace(events).filter((t) => t === "enter:C")).toHaveLength(3);
    expect(trace(events).filter((t) => t === "enter:M")).toHaveLength(2);
    expect(events.at(-1)?.type).toBe("finish");
    expect(engine.nodeStatus).toMatchObject({ C: "completed", M: "completed", E: "completed" });
  });

  it("loop tanpa akhir berhenti dengan error maxSteps", async () => {
    const answers = Array.from({ length: 500 }, () => ({ lengkap: false }));
    const { events } = await run(LOOP, answers, 30);
    expect(events.at(-1)).toMatchObject({ type: "error", code: "maxSteps", max: 30 });
  });

  it("tidak ada kondisi cocok dan tanpa default: error noMatch pada gateway", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:exclusiveGateway id="G" name="G"/><bpmn:endEvent id="E1"/><bpmn:endEvent id="E2"/>${flow("f1", "S", "G")}${flow("f2", "G", "E1", "x == true")}${flow("f3", "G", "E2", "x == 5")}`);
    const { events, engine } = await run(xml, [{ x: false }]);
    expect(events.at(-1)).toMatchObject({ type: "error", code: "noMatch", nodeId: "G" });
    expect(engine.nodeStatus.G).toBe("error");
  });

  it("jalan buntu: error deadEnd", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:task id="T" name="T"/>${flow("f1", "S", "T")}`);
    expect((await run(xml)).events.at(-1)).toMatchObject({ type: "error", code: "deadEnd", nodeId: "T" });
  });

  it("tidak ada Start Event: error noStart", async () => {
    expect((await run(wrap(`<bpmn:task id="T"/>`))).events.at(-1)).toMatchObject({ type: "error", code: "noStart" });
  });

  it("percabangan dari Task (tanpa XOR) ditolak, bukan ditebak", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:task id="T" name="T"/><bpmn:endEvent id="E1"/><bpmn:endEvent id="E2"/>${flow("f1", "S", "T")}${flow("f2", "T", "E1")}${flow("f3", "T", "E2")}`);
    expect((await run(xml)).events.at(-1)).toMatchObject({ type: "error", code: "unsupportedBranch", nodeId: "T" });
  });

  it("elemen tidak didukung dengan satu alur keluar dilewati dengan peringatan", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:parallelGateway id="PG" name="Paralel"/><bpmn:endEvent id="E"/>${flow("f1", "S", "PG")}${flow("f2", "PG", "E")}`);
    const { events } = await run(xml);
    expect(events.find((e) => e.type === "enter" && e.nodeId === "PG")).toMatchObject({ warning: "unsupported" });
    expect(events.at(-1)?.type).toBe("finish");
  });

  it("kondisi yang tidak dapat dibaca: error badCondition", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:exclusiveGateway id="G" name="G" default="f3"/><bpmn:endEvent id="E1"/><bpmn:endEvent id="E2"/>${flow("f1", "S", "G")}${flow("f2", "G", "E1", "foo bar baz")}${flow("f3", "G", "E2")}`);
    const { events } = await run(xml, [{}]);
    expect(events.at(-1)).toMatchObject({ type: "error", code: "badCondition", detail: "foo bar baz" });
  });
});

describe("evaluasi kondisi", () => {
  const vars = { ok: true, umur: 20, kota: "Jakarta Barat", kosong: "  " };
  const ev = (variable: string, operator: Parameters<typeof evaluateCondition>[0]["operator"], value?: CondValue) => evaluateCondition({ variable, operator, value }, vars);
  it("==, != dan toleransi tipe", () => {
    expect(ev("ok", "==", true)).toBe(true);
    expect(ev("ok", "==", false)).toBe(false);
    expect(ev("ok", "!=", false)).toBe(true);
    expect(ev("ok", "==", "true")).toBe(true);
    expect(ev("tidakAda", "==", true)).toBe(false);
    expect(ev("tidakAda", "!=", true)).toBe(true);
  });
  it("perbandingan angka", () => {
    expect(ev("umur", ">=", 17)).toBe(true);
    expect(ev("umur", "<", 17)).toBe(false);
    expect(ev("umur", ">", 20)).toBe(false);
    expect(ev("umur", "<=", 20)).toBe(true);
    expect(ev("kota", ">", 1)).toBe(false);
    expect(ev("kosong", ">", -1)).toBe(false);
  });
  it("contains dan isEmpty", () => {
    expect(ev("kota", "contains", "jakarta")).toBe(true);
    expect(ev("kota", "contains", "Bandung")).toBe(false);
    expect(ev("kosong", "isEmpty")).toBe(true);
    expect(ev("tidakAda", "isEmpty")).toBe(true);
    expect(ev("kota", "isEmpty")).toBe(false);
  });
});

describe("posisi token pada panah", () => {
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
  it("mengikuti tikungan", () => {
    expect(pointAt(pts, 0)).toEqual({ x: 0, y: 0 });
    expect(pointAt(pts, 0.5)).toEqual({ x: 10, y: 0 });
    expect(pointAt(pts, 0.75)).toEqual({ x: 10, y: 5 });
    expect(pointAt(pts, 1)).toEqual({ x: 10, y: 10 });
    expect(pointAt([], 0.5)).toBeNull();
  });
});
