import { describe, it, expect } from "vitest";
import { buildGraph } from "@/features/simulation/graph";
import { SimulationEngine, type EngineEvent } from "@/features/simulation/engine";
import { flow, wrap } from "./helpers";

const HEAD = '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="x">';
const collab = (parts: string, msgs: string, procs: string) => `${HEAD}<bpmn:collaboration id="C">${parts}${msgs}</bpmn:collaboration>${procs}</bpmn:definitions>`;
const proc = (id: string, body: string) => `<bpmn:process id="${id}">${body}</bpmn:process>`;
const msgDef = "<bpmn:messageEventDefinition/>";

async function drive(xml: string, opts: { startId?: string; pick?: string } = {}) {
  const engine = new SimulationEngine(await buildGraph(xml), { startId: opts.startId });
  const ev: EngineEvent[] = [];
  let e = engine.advance();
  for (let i = 0; i < 500; i++) {
    ev.push(e);
    if (e.type === "finish" || e.type === "error") break;
    e = e.type === "decision" ? engine.advance({ values: {}, flowId: opts.pick }) : engine.advance();
  }
  return { engine, ev };
}
const entered = (ev: EngineEvent[]) => ev.filter((e) => e.type === "enter").map((e) => (e as { nodeId: string }).nodeId);
const idx = (ev: EngineEvent[], pred: (e: EngineEvent) => boolean) => ev.findIndex(pred);

describe("Gateway Paralel", () => {
  const PAR = wrap(
    `<bpmn:startEvent id="S"/><bpmn:parallelGateway id="G1" name="Pecah"/><bpmn:task id="A" name="A"/><bpmn:task id="B" name="B"/><bpmn:parallelGateway id="G2" name="Gabung"/><bpmn:endEvent id="E"/>` +
    `${flow("f1", "S", "G1")}${flow("f2", "G1", "A")}${flow("f3", "G1", "B")}${flow("f4", "A", "G2")}${flow("f5", "B", "G2")}${flow("f6", "G2", "E")}`,
  );

  it("pecah menjalankan kedua cabang, gabung menunggu yang terlambat, lalu satu token lanjut", async () => {
    const { ev, engine } = await drive(PAR);
    expect(entered(ev)).toEqual(expect.arrayContaining(["A", "B", "G2", "E"]));
    expect(entered(ev).filter((n) => n === "A")).toHaveLength(1);
    expect(entered(ev).filter((n) => n === "E")).toHaveLength(1);                    // hanya satu token lolos gabungan
    const waits = ev.filter((e) => e.type === "wait");
    expect(waits).toEqual([expect.objectContaining({ nodeId: "G2", reason: "join" })]);
    const joined = ev.find((e) => e.type === "complete" && e.nodeId === "G2") as Extract<EngineEvent, { type: "complete" }>;
    expect(joined.merged).toHaveLength(1);
    expect(idx(ev, (e) => e.type === "wait")).toBeLessThan(idx(ev, (e) => e.type === "complete" && e.nodeId === "G2"));
    expect(ev.at(-1)?.type).toBe("finish");
    expect(Object.values(engine.nodeStatus).every((s) => s === "completed")).toBe(true);
  });

  it("pecah tanpa gabungan: selesai hanya setelah SEMUA cabang mencapai End", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:parallelGateway id="G" name="P"/><bpmn:endEvent id="E1"/><bpmn:endEvent id="E2"/>${flow("f1", "S", "G")}${flow("f2", "G", "E1")}${flow("f3", "G", "E2")}`);
    const { ev } = await drive(xml);
    const ends = ev.filter((e) => e.type === "complete" && e.ended);
    expect(ends).toHaveLength(2);
    expect(idx(ev, (e) => e.type === "finish")).toBeGreaterThan(Math.max(...ends.map((e) => ev.indexOf(e))));
  });

  it("Task dengan dua alur keluar memecah secara paralel (BPMN: pecahan implisit)", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:task id="T" name="T"/><bpmn:endEvent id="E1"/><bpmn:endEvent id="E2"/>${flow("f1", "S", "T")}${flow("f2", "T", "E1")}${flow("f3", "T", "E2")}`);
    const { ev } = await drive(xml);
    expect(entered(ev)).toEqual(expect.arrayContaining(["E1", "E2"]));
    expect(ev.at(-1)?.type).toBe("finish");
  });

  it("XOR lalu gabungan paralel = macet; dilaporkan sebagai deadlock di gabungan", async () => {
    const xml = wrap(
      `<bpmn:startEvent id="S"/><bpmn:exclusiveGateway id="X" name="Pilih"/><bpmn:task id="A" name="A"/><bpmn:task id="B" name="B"/><bpmn:parallelGateway id="J" name="Gabung"/><bpmn:endEvent id="E"/>` +
      `${flow("f1", "S", "X")}<bpmn:sequenceFlow id="f2" name="a" sourceRef="X" targetRef="A"/><bpmn:sequenceFlow id="f3" name="b" sourceRef="X" targetRef="B"/>${flow("f4", "A", "J")}${flow("f5", "B", "J")}${flow("f6", "J", "E")}`,
    );
    const { ev } = await drive(xml, { pick: "f2" });
    expect(ev.at(-1)).toMatchObject({ type: "error", code: "deadlock", nodeId: "J" });
  });
});

describe("pesan antar-Pool", () => {
  const PARTS = '<bpmn:participant id="Pa" name="Pemohon" processRef="P1"/><bpmn:participant id="Pb" name="Petugas" processRef="P2"/>';
  const PING = collab(
    PARTS, '<bpmn:messageFlow id="mf1" sourceRef="K" targetRef="M2"/><bpmn:messageFlow id="mf2" sourceRef="R" targetRef="W"/>',
    proc("P1", `<bpmn:startEvent id="S1"/><bpmn:sendTask id="K" name="Kirim"/><bpmn:receiveTask id="W" name="Tunggu balasan"/><bpmn:endEvent id="E1"/>${flow("a1", "S1", "K")}${flow("a2", "K", "W")}${flow("a3", "W", "E1")}`) +
    proc("P2", `<bpmn:startEvent id="M2" name="Pesan masuk">${msgDef}</bpmn:startEvent><bpmn:sendTask id="R" name="Balas"/><bpmn:endEvent id="E2"/>${flow("b1", "M2", "R")}${flow("b2", "R", "E2")}`),
  );

  it("pesan memicu Pool lain dan balasan melepas penerima yang sedang menunggu", async () => {
    const { ev, engine } = await drive(PING, { startId: "S1" });
    const msgs = ev.filter((e) => e.type === "message") as Extract<EngineEvent, { type: "message" }>[];
    expect(msgs.map((m) => [m.flowId, m.fromName, m.toName, m.external])).toEqual([["mf1", "Kirim", "Pesan masuk", false], ["mf2", "Balas", "Tunggu balasan", false]]);
    expect(ev).toContainEqual(expect.objectContaining({ type: "wait", nodeId: "W", reason: "message" }));
    const iWait = idx(ev, (e) => e.type === "wait");
    const iReply = idx(ev, (e) => e.type === "message" && e.flowId === "mf2");
    const iE1 = idx(ev, (e) => e.type === "enter" && e.nodeId === "E1");
    expect(iWait).toBeLessThan(iReply);
    expect(iReply).toBeLessThan(iE1);                      // E1 baru tercapai setelah balasan tiba
    expect(entered(ev)).toEqual(expect.arrayContaining(["M2", "R", "E2", "E1"]));
    expect(ev.at(-1)?.type).toBe("finish");
    expect(engine.flowStatus).toMatchObject({ mf1: "taken", mf2: "taken" });
  });

  it("Pool yang tidak dipilih dan tidak dipicu pesan tidak berjalan (skipped)", async () => {
    const { engine, ev } = await drive(PING, { startId: "S1" });
    const only = collab(PARTS, "", proc("P1", `<bpmn:startEvent id="S1"/><bpmn:endEvent id="E1"/>${flow("a1", "S1", "E1")}`) + proc("P2", `<bpmn:startEvent id="S2"/><bpmn:endEvent id="E2"/>${flow("b1", "S2", "E2")}`));
    const r = await drive(only, { startId: "S1" });
    expect(entered(r.ev)).toEqual(["S1", "E1"]);
    expect(r.engine.nodeStatus).toMatchObject({ S2: "skipped", E2: "skipped" });
    expect(ev.length).toBeGreaterThan(0); expect(engine.isFinished).toBe(true);
  });

  it("menunggu pesan dari pihak luar: meminta konfirmasi pengguna, lalu lanjut", async () => {
    const xml = collab(
      '<bpmn:participant id="Pa" name="Kita" processRef="P1"/><bpmn:participant id="Pbb" name="Pihak luar"/>', '<bpmn:messageFlow id="mf" sourceRef="Pbb" targetRef="Rx"/>',
      proc("P1", `<bpmn:startEvent id="S"/><bpmn:receiveTask id="Rx" name="Terima dokumen"/><bpmn:endEvent id="E"/>${flow("f1", "S", "Rx")}${flow("f2", "Rx", "E")}`),
    );
    const { ev } = await drive(xml, { startId: "S" });
    const d = ev.find((e) => e.type === "decision") as Extract<EngineEvent, { type: "decision" }>;
    expect(d.request).toMatchObject({ kind: "message", gatewayName: "Terima dokumen", senders: ["Pihak luar"] });
    expect(ev.at(-1)?.type).toBe("finish");
    expect(entered(ev)).toContain("E");
  });

  it("mengirim ke Pool tanpa proses (kotak hitam): tercatat sebagai pesan luar, proses tetap jalan", async () => {
    const xml = collab(
      '<bpmn:participant id="Pa" name="Kita" processRef="P1"/><bpmn:participant id="Pbb" name="Bank"/>', '<bpmn:messageFlow id="mf" sourceRef="K" targetRef="Pbb"/>',
      proc("P1", `<bpmn:startEvent id="S"/><bpmn:sendTask id="K" name="Kirim tagihan"/><bpmn:endEvent id="E"/>${flow("f1", "S", "K")}${flow("f2", "K", "E")}`),
    );
    const { ev } = await drive(xml, { startId: "S" });
    expect(ev.find((e) => e.type === "message")).toMatchObject({ external: true, toName: "Bank" });
    expect(ev.at(-1)?.type).toBe("finish");
  });

  it("Event penangkap tanpa pesan masuk tetap dilewati otomatis (perilaku lama terjaga)", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:intermediateCatchEvent id="C" name="Tunggu">${msgDef}</bpmn:intermediateCatchEvent><bpmn:endEvent id="E"/>${flow("f1", "S", "C")}${flow("f2", "C", "E")}`);
    const { ev } = await drive(xml);
    expect(ev.some((e) => e.type === "wait" || e.type === "decision")).toBe(false);
    expect(ev.at(-1)?.type).toBe("finish");
  });
});
