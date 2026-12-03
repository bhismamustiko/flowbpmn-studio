import { describe, it, expect } from "vitest";
import { processToBpmn } from "@/features/ai/bpmn";
import { parseAiProcess, type AiProcess } from "@/features/ai/schema";
import { validateBpmnXml } from "@/features/bpmn/validator";
import { buildGraph } from "@/features/simulation/graph";
import { SimulationEngine, type EngineEvent } from "@/features/simulation/engine";
import { MAGANG, MANUAL } from "./ai-fixtures";

const proc = (raw: unknown) => (parseAiProcess(raw) as { value: AiProcess }).value;
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("AI → BPMN", () => {
  it("menghasilkan XML valid tanpa kesalahan validasi (dengan Pool dan Lane)", async () => {
    const { xml } = processToBpmn(proc(MAGANG));
    expect(xml).toContain("bpmn:laneSet");
    expect((await validateBpmnXml(xml)).filter((i) => i.level === "error")).toEqual([]);
  });

  it("hasil dengan kondisi dapat disimulasikan: loop dua kali lalu selesai", async () => {
    const g = await buildGraph(processToBpmn(proc(MAGANG)).xml);
    expect(g.processes).toEqual([expect.objectContaining({ name: "Pengajuan magang" })]);
    const engine = new SimulationEngine(g);
    const answers = [{ berkasLengkap: false }, { berkasLengkap: false }, { berkasLengkap: true }];
    const entered: string[] = [];
    let ev: EngineEvent = engine.advance();
    while (ev.type !== "finish" && ev.type !== "error") {
      if (ev.type === "enter") entered.push(ev.nodeName);
      ev = ev.type === "decision" ? engine.advance({ values: answers.shift() ?? {} }) : engine.advance();
    }
    expect(ev.type).toBe("finish");
    expect(entered.filter((n) => n === "Periksa berkas")).toHaveLength(3);
    expect(entered.filter((n) => n === "Lengkapi berkas")).toHaveLength(2);
    expect(entered.at(-1)).toBe("Selesai");
  });

  it("tanpa pelaksana: tanpa Pool, dan gateway tanpa kondisi memakai pilih manual", async () => {
    const { xml } = processToBpmn(proc(MANUAL));
    expect(xml).not.toContain("laneSet");
    expect(xml).not.toContain("collaboration");
    const issues = await validateBpmnXml(xml);
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
    expect(issues.some((i) => i.code === "xorManual")).toBe(true);
    const engine = new SimulationEngine(await buildGraph(xml));
    let ev = engine.advance();
    while (ev.type !== "decision") ev = engine.advance();
    expect(ev.request.manual).toBe(true);
    expect(ev.request.branches.map((b) => b.label)).toEqual(["Disetujui", "Ditolak"]);
  });

  it("tata letak: tidak ada elemen yang bertumpuk dan semuanya berada di dalam lane-nya", () => {
    const b = processToBpmn(proc(MAGANG));
    const ids = Object.keys(b.boxes);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) expect(overlap(b.boxes[ids[i]], b.boxes[ids[j]]), `${ids[i]} vs ${ids[j]}`).toBe(false);
    const mahasiswa = b.lanes[0], staf = b.lanes[1];
    for (const id of ["s1", "t1", "t4"]) {
      expect(b.boxes[id].cy).toBeGreaterThan(mahasiswa.y);
      expect(b.boxes[id].cy).toBeLessThan(mahasiswa.y + mahasiswa.h);
    }
    for (const id of ["t2", "g1", "t3", "e1"]) {
      expect(b.boxes[id].cy).toBeGreaterThan(staf.y);
      expect(b.boxes[id].cy).toBeLessThan(staf.y + staf.h);
    }
  });

  it("kolom bertambah mengikuti urutan langkah (kiri ke kanan), loop tidak merusak urutan", () => {
    const b = processToBpmn(proc(MAGANG)).boxes;
    const order = ["s1", "t1", "t2", "g1", "t3", "e1"].map((id) => b[id].cx);
    expect([...order].sort((a, c) => a - c)).toEqual(order);
  });

  it("cabang bersaing di kolom yang sama ditumpuk, tidak saling menimpa", () => {
    const b = processToBpmn(proc(MANUAL)).boxes;
    expect(b.a.cx).toBe(b.b.cx);
    expect(b.a.cy).not.toBe(b.b.cy);
    expect(overlap(b.a, b.b)).toBe(false);
  });

  it("karakter khusus di nama dan kondisi di-escape (tidak bisa menyisipkan XML)", async () => {
    const m = JSON.parse(JSON.stringify(MAGANG));
    m.elements[2].name = 'Periksa <b>"berkas"</b> & "data"';
    m.title = "A & B <C>";
    const { xml } = processToBpmn(proc(m));
    expect(xml).not.toContain("<b>");
    expect(xml).toContain("&lt;b&gt;");
    expect(xml).toContain("&amp;");
    expect((await validateBpmnXml(xml)).filter((i) => i.level === "error")).toEqual([]);
  });
});
