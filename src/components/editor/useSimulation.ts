"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { CondValue } from "@/features/bpmn/condition";
import { validateBpmnXml } from "@/features/bpmn/validator";
import { BpmnSimView } from "@/features/simulation/bpmnView";
import { SimulationEngine, type DecisionRequest, type EngineEvent } from "@/features/simulation/engine";
import { buildGraph } from "@/features/simulation/graph";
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
  const runner = useRef<SimulationRunner | null>(null);
  const view = useRef<BpmnSimView | null>(null);
  const resolver = useRef<((v: Record<string, CondValue>) => void) | null>(null);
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

  const start = useCallback(async (): Promise<"started" | "blocked" | "failed"> => {
    const m = modeler.current;
    if (!m) return "failed";
    reset();
    try {
      const { xml } = await m.saveXML();
      const errors = (await validateBpmnXml(xml)).filter((i) => i.level === "error").length;
      if (errors > 0) { setBlocked(errors); return "blocked"; }
      const engine = new SimulationEngine(await buildGraph(xml));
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
  }, [modeler, reset]);

  const pause = useCallback(() => { runner.current?.pause(); setPaused(true); }, []);
  const resume = useCallback(() => { runner.current?.resume(); setPaused(false); }, []);
  const setSpeed = useCallback((s: number) => { speedRef.current = s; setSpeedState(s); if (runner.current) runner.current.speed = s; }, []);
  const submitDecision = useCallback((values: Record<string, CondValue>) => { setDecision(null); resolver.current?.(values); resolver.current = null; }, []);
  const isActive = useCallback(() => runner.current !== null, []);

  useEffect(() => () => { runner.current?.cancel(); view.current?.clear(); }, []);

  return { state, paused, speed, log, variables, decision, blocked, note, start, pause, resume, reset, setSpeed, submitDecision, isActive };
}
