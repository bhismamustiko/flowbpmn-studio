"use client";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n/dict";
import type { CondValue } from "@/features/bpmn/condition";
import type { DecisionAnswer, DecisionRequest, EngineEvent } from "@/features/simulation/engine";
import type { SimProcess } from "@/features/simulation/graph";
import type { SimState } from "./useSimulation";

type T = (k: Key, p?: Record<string, string | number>) => string;
const SPEEDS = [0.5, 1, 2, 4];

export function formatEvent(ev: EngineEvent, t: T): { text: string; tone: "ok" | "warn" | "err" | "info" } {
  switch (ev.type) {
    case "enter": {
      if (ev.nodeType === "event") {
        const k: Key = ev.catching ? (ev.eventKind === "message" ? "sim_waitMessage" : ev.eventKind === "timer" ? "sim_waitTimer" : "sim_passEvent") : ev.eventKind === "message" ? "sim_sendMessage" : "sim_passEvent";
        return { text: t(k, { name: ev.nodeName }), tone: "warn" };
      }
      return { text: t("sim_enter", { name: ev.nodeName }) + (ev.warning ? ` — ${t("w_unsupported", { name: ev.nodeName, type: ev.bpmnType })}` : ""), tone: ev.warning ? "warn" : "info" };
    }
    case "complete": return { text: ev.merged?.length ? t("sim_merged", { n: ev.merged.length + 1, name: ev.nodeName }) : t("sim_complete", { name: ev.nodeName }), tone: "ok" };
    case "wait": return { text: t(ev.reason === "join" ? "sim_waitJoin" : "sim_waitMsg", { name: ev.nodeName }), tone: "warn" };
    case "message": return { text: t(ev.external ? "sim_messageExternal" : "sim_message", { from: ev.fromName, to: ev.toName }), tone: "info" };
    case "take": return { text: ev.flowName ? t("sim_takeLabeled", { from: ev.fromName, to: ev.toName, label: ev.flowName }) : t("sim_take", { from: ev.fromName, to: ev.toName }), tone: "info" };
    case "decision": return { text: t("sim_decision", { name: ev.request.gatewayName }), tone: "warn" };
    case "finish": return { text: t("sim_finish"), tone: "ok" };
    case "error": return { text: t(`e_${ev.code}` as Key, { name: ev.nodeName ?? "", detail: ev.detail ?? "", n: ev.max }), tone: "err" };
  }
  // Semua tipe EngineEvent sudah ditangani di atas; ini hanya agar TypeScript tahu fungsi selalu mengembalikan nilai.
  return { text: "", tone: "info" };
}

const toneCls = { ok: "text-emerald-700", warn: "text-amber-700", err: "font-semibold text-red-700", info: "text-slate-600" };

export function SimBar(p: {
  state: SimState; paused: boolean; speed: number; blocked: number;
  onPlay: () => void; onPause: () => void; onResume: () => void; onReset: () => void; onSpeed: (s: number) => void;
}) {
  const { t } = useI18n();
  const shown = p.state === "running" && p.paused ? "paused" : p.state;
  const label: Record<string, Key> = { idle: "simIdle", running: "simRunning", paused: "simPaused", waiting: "simWaiting", completed: "simDone", error: "simError" };
  const dot: Record<string, string> = { idle: "bg-slate-400", running: "bg-amber-500", paused: "bg-slate-500", waiting: "bg-amber-500", completed: "bg-emerald-500", error: "bg-red-500" };
  const btn = "rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40";
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 flex flex-col items-center gap-2">
      {p.blocked > 0 && <p className="pointer-events-auto rounded-lg bg-red-600 px-3 py-1.5 text-xs text-white shadow">{t("simBlocked", { n: p.blocked })}</p>}
      <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 shadow-lg">
        {p.state === "idle" && <button className={`${btn} bg-[#14213d] text-white`} onClick={p.onPlay}>▶ {t("play")}</button>}
        {p.state === "running" && !p.paused && <button className={`${btn} bg-[#14213d] text-white`} onClick={p.onPause}>⏸ {t("pause")}</button>}
        {p.state === "running" && p.paused && <button className={`${btn} bg-[#14213d] text-white`} onClick={p.onResume}>▶ {t("resume")}</button>}
        {p.state === "waiting" && <button className={`${btn} bg-[#14213d] text-white`} disabled>⏸ {t("pause")}</button>}
        {(p.state === "completed" || p.state === "error") && <button className={`${btn} bg-[#14213d] text-white`} onClick={p.onPlay}>↻ {t("replay")}</button>}
        <button className={`${btn} border border-slate-300 text-slate-700`} onClick={p.onReset} disabled={p.state === "idle"}>⟲ {t("resetSim")}</button>
        <span className="h-5 w-px bg-slate-200" />
        <label className="flex items-center gap-1 text-xs text-slate-500">{t("speed")}
          <select value={p.speed} onChange={(e) => p.onSpeed(Number(e.target.value))} className="rounded border border-slate-300 px-1 py-0.5 text-xs text-slate-700">
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
        </label>
        <span className="h-5 w-px bg-slate-200" />
        <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700" role="status">
          <span className={`h-2 w-2 rounded-full ${dot[shown]}`} />{t(label[shown])}
        </span>
      </div>
    </div>
  );
}

export function DecisionCard({ request, onSubmit }: { request: DecisionRequest; onSubmit: (a: DecisionAnswer) => void }) {
  const { t } = useI18n();
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(request.variables.map((v) => [v.name, v.value === undefined ? (v.kind === "boolean" ? "true" : "") : String(v.value)])));
  const ready = request.variables.every((v) => v.kind !== "number" || (vals[v.name]?.trim() !== "" && !Number.isNaN(Number(vals[v.name]))));
  const submit = () => onSubmit({ values: Object.fromEntries(request.variables.map((v) => [v.name, v.kind === "boolean" ? vals[v.name] === "true" : v.kind === "number" ? Number(vals[v.name]) : vals[v.name] ?? ""])) });
  const field = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200";
  const box = "absolute left-1/2 top-4 w-[22rem] max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-xl border border-amber-300 bg-white p-4 shadow-xl";
  const title = t("decisionTitle", { name: request.gatewayName });

  if (request.kind === "message") {
    return (
      <div className={box} role="dialog" aria-label={title}>
        <h3 className="text-sm font-semibold text-[#14213d]">✉ {t("decisionMsgTitle", { name: request.gatewayName })}</h3>
        <p className="mt-1 text-xs text-slate-500">{t("decisionMsgHint", { from: (request.senders ?? []).join(", ") })}</p>
        <button onClick={() => onSubmit({ values: {} })} className="mt-3 w-full rounded-lg bg-[#14213d] py-2 text-sm font-semibold text-white">{t("msgAccept")}</button>
      </div>
    );
  }
  if (request.manual) {
    return (
      <div className={box} role="dialog" aria-label={title}>
        <h3 className="text-sm font-semibold text-[#14213d]">◆ {title}</h3>
        <p className="mt-1 text-xs text-slate-500">{t("manualHint")}</p>
        <ul className="mt-3 space-y-2">
          {request.branches.map((b) => (
            <li key={b.flowId}>
              <button onClick={() => onSubmit({ values: {}, flowId: b.flowId })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm font-medium text-[#14213d] hover:border-[#14213d] hover:bg-slate-50">
                {b.label}
                {b.named && <span className="block text-xs font-normal text-slate-500">→ {b.targetName}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className={box} role="dialog" aria-label={title}>
      <h3 className="text-sm font-semibold text-[#14213d]">◆ {title}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("decisionHint")}</p>
      <div className="mt-3 space-y-3">
        {request.variables.map((v) => (
          <div key={v.name} className="text-xs text-slate-600">
            <span className="font-mono font-semibold text-[#14213d]">{v.name}</span>
            {v.kind === "boolean" ? (
              <div className="mt-1 flex gap-2">
                {(["true", "false"] as const).map((o) => (
                  <button key={o} onClick={() => setVals({ ...vals, [v.name]: o })} aria-pressed={vals[v.name] === o}
                    className={`flex-1 rounded-md border px-2 py-1.5 text-sm font-medium ${vals[v.name] === o ? "border-[#14213d] bg-[#14213d] text-white" : "border-slate-300 hover:bg-slate-50"}`}>
                    {o === "true" ? t("valTrue") : t("valFalse")}
                  </button>
                ))}
              </div>
            ) : (
              <input type={v.kind === "number" ? "number" : "text"} value={vals[v.name] ?? ""} onChange={(e) => setVals({ ...vals, [v.name]: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" && ready) submit(); }} className={field} autoFocus />
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
        <div className="font-semibold uppercase tracking-wider">{t("decisionBranches")}</div>
        <ul className="mt-1 space-y-0.5">
          {request.branches.map((b) => <li key={b.flowId}>• {b.label}: <span className="font-mono">{b.condition || "—"}</span> {b.isDefault && t("defaultTag")}</li>)}
        </ul>
      </div>
      <button onClick={submit} disabled={!ready} className="mt-3 w-full rounded-lg bg-[#14213d] py-2 text-sm font-semibold text-white disabled:opacity-40">{t("continueBtn")}</button>
    </div>
  );
}

interface Picker { processes: SimProcess[]; procId?: string; startId?: string; locked: boolean; onProcess: (id: string) => void; onStart: (id: string) => void }

export function SimPanel({ log, variables, note, picker }: { log: EngineEvent[]; variables: Record<string, CondValue>; note: "edit" | null; picker: Picker }) {
  const { t } = useI18n();
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [log.length]);
  const vars = Object.entries(variables);
  return (
    <div className="space-y-5 text-sm">
      {note && <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">{t("simEditReset")}</p>}
      {(picker.processes.length > 1 || (picker.processes[0]?.starts.length ?? 0) > 1) && (
        <section className="space-y-3">
          {picker.processes.length > 1 && (
            <label className="block text-xs text-slate-500">{t("simProcess")}
              <select value={picker.procId} disabled={picker.locked} onChange={(e) => picker.onProcess(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-800 disabled:opacity-50">
                {picker.processes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          {(picker.processes.find((p) => p.id === picker.procId)?.starts.length ?? 0) > 1 && (
            <label className="block text-xs text-slate-500">{t("simStartEvent")}
              <select value={picker.startId} disabled={picker.locked} onChange={(e) => picker.onStart(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-800 disabled:opacity-50">
                {picker.processes.find((p) => p.id === picker.procId)?.starts.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
              </select>
            </label>
          )}
        </section>
      )}
      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t("simVariables")}</h3>
        {vars.length === 0 ? <p className="mt-2 text-xs text-slate-400">{t("simNoVariables")}</p> : (
          <ul className="mt-2 space-y-1">{vars.map(([k, v]) => <li key={k} className="font-mono text-xs"><span className="text-[#14213d]">{k}</span> = {String(v)}</li>)}</ul>
        )}
      </section>
      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t("simLog")}</h3>
        {log.length === 0 ? <p className="mt-2 text-xs text-slate-400">{t("simNoLog")}</p> : (
          <ol className="mt-2 space-y-1">
            {log.map((ev, i) => { const f = formatEvent(ev, t); return <li key={i} className={`text-xs ${toneCls[f.tone]}`}>{i + 1}. {f.text}</li>; })}
            <li ref={end} />
          </ol>
        )}
      </section>
    </div>
  );
}
