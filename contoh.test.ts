import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { isBpmnXml } from "@/features/bpmn/template";
import { validateBpmnXml } from "@/features/bpmn/validator";
import { buildGraph } from "@/features/simulation/graph";
import { SimulationEngine, type EngineEvent } from "@/features/simulation/engine";

const xml = readFileSync("examples/contoh-loop-berkas.bpmn", "utf8");

describe("file contoh: loop pemeriksaan berkas", () => {
  it("lolos pemeriksaan impor dan validasi tanpa masalah apa pun", async () => {
    expect(isBpmnXml(xml)).toBe(true);
    expect(await validateBpmnXml(xml)).toEqual([]);
  });
  it("loop dua kali lalu keluar: Periksa dijalankan 3 kali, Lengkapi 2 kali", async () => {
    const engine = new SimulationEngine(await buildGraph(xml));
    const answers = [{ lengkap: false }, { lengkap: false }, { lengkap: true }];
    const enters: string[] = [];
    let ev: EngineEvent = engine.advance();
    while (ev.type !== "finish" && ev.type !== "error") {
      if (ev.type === "enter") enters.push(ev.nodeId);
      ev = ev.type === "decision" ? engine.advance({ values: answers.shift() ?? {} }) : engine.advance();
    }
    expect(ev.type).toBe("finish");
    expect(enters.filter((n) => n === "Task_Periksa")).toHaveLength(3);
    expect(enters.filter((n) => n === "Task_Lengkapi")).toHaveLength(2);
    expect(enters.at(-1)).toBe("End_1");
    expect(engine.nodeStatus.Task_Terima).toBe("completed");
  });
});
