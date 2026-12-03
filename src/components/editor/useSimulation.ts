"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { validateBpmnXml } from "@/features/bpmn/validator";
import { BpmnSimView } from "@/features/simulation/bpmnView";
import { SimulationEngine, type DecisionAnswer, type DecisionRequest, type EngineEvent } from "@/features/simulation/engine";
import { buildGraph, type SimProcess } from "@/features/simulation/graph";
import type { CondValue } from "@/features/bpmn/condition";
import { SimulationRunner, type RunnerStatus } from "@/features/simulation/runner";

export type SimState = "idle" | RunnerStatus;

/** Menghubungkan mesin simulasi, runner, dan tampilan kanvas ke React. */
export function useSimulation(modeler: MutableRefObject<any>) {
  const [state, setState] = useState<SimState>("idle");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeedState] = useState(1);
  const [log, setLog] = useState<EngineEvent[]>([]);
  const [variables, setVariables] = useState<Record<string, CondValue>>({});
  const [decision, setDecision] = useState<{ request: DecisionRequest; seq: number } | null>(null);
  const [blocked, setBlocked] = useState(0);
  const [note, setNote] = useState<"edit" | null>(null);
  const [processes, setProcesses] = useState<SimProcess[]>([]);
  const [procSel, setProcSel] = useState("");
  const [startSel, setStartSel] = useState("");
  const runner = useRef<SimulationRunner | null>(null);
  const view = useRef<BpmnSimView | null>(null);
  const resolver = useRef<((v: DecisionAnswer) => void) | null>(null);
  const speedRef = useRef(1);
  const seq = useRef(0);

  const reset = useCallback((reason?: "edit") => {
    const active = runner.current !== null;
    runner.current?.cancel();
    view.current?.clear();
    runner.current = null;
    view.current = null;
    resolver.current = null;
    setState("idle"); setPaused(false); setDecision(null); setLog([]); setVariables({}); setBlocked(0);
    setNote(active && reason === "edit" ? "edit" : null);
  }, []);

  const effProc = processes.find((p) => p.id === procSel) ?? processes[0];
  const effStart = effProc?.starts.find((s) => s.id === startSel)?.id ?? effProc?.starts[0]?.id;

  /** Memperbarui daftar proses/Start Event yang bisa dipilih dari XML terbaru. */
  const refreshFromXml = useCallback((xml: string) => {
    buildGraph(xml).then((g) => setProcesses(g.processes.filter((p) => p.starts.length > 0))).catch(() => setProcesses([]));
  }, []);
  const setProcess = useCallback((id: string) => { setProcSel(id); setStartSel(""); }, []);

  const start = useCallback(async (): Promise<"started" | "blocked" | "failed"> => {
    const m = modeler.current;
    if (!m) return "failed";
    reset();
    try {
      const { xml } = await m.saveXML();
      const errors = (await validateBpmnXml(xml)).filter((i) => i.level === "error").length;
      if (errors > 0) { setBlocked(errors); return "blocked"; }
      const engine = new SimulationEngine(await buildGraph(xml), { startId: effStart });
      const v = new BpmnSimView(m, {
        onEvent: (ev) => { setLog((l) => [...l, ev]); setVariables({ ...engine.variables }); },
        ask: (request) => new Promise((resolve) => { resolver.current = resolve; setDecision({ request, seq: ++seq.current }); }),
        status: (s) => setState(s),
      });
      const r = new SimulationRunner(engine, v);
      r.speed = speedRef.current;
      view.current = v;
      runner.current = r;
      setState("running");
      void r.run().catch(() => setState("error"));
      return "started";
    } catch {
      reset();
      return "failed";
    }
  }, [modeler, reset, effStart]);

  const pause = useCallback(() => { runner.current?.pause(); setPaused(true); }, []);
  const resume = useCallback(() => { runner.current?.resume(); setPaused(false); }, []);
  const setSpeed = useCallback((s: number) => { speedRef.current = s; setSpeedState(s); if (runner.current) runner.current.speed = s; }, []);
  const submitDecision = useCallback((answer: DecisionAnswer) => { setDecision(null); resolver.current?.(answer); resolver.current = null; }, []);
  const isActive = useCallback(() => runner.current !== null, []);

  useEffect(() => () => { runner.current?.cancel(); view.current?.clear(); }, []);

  return { state, paused, speed, log, variables, decision, blocked, note, processes, procId: effProc?.id, startId: effStart, refreshFromXml, setProcess, setStart: setStartSel, start, pause, resume, reset, setSpeed, submitDecision, isActive };
}
