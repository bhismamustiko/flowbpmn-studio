"use client";
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "bpmn-js/dist/assets/bpmn-font/css/bpmn.css";
import BpmnModeler from "bpmn-js/lib/Modeler";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n/dict";
import LangSwitch from "@/components/shared/LangSwitch";
import { SyncBadge } from "@/components/shared/AccountMenu";
import { useSync } from "@/features/sync/SyncProvider";
import PropertiesPanel, { type PanelActions, type Selected } from "./PropertiesPanel";
import ValidationPanel from "./ValidationPanel";
import { DecisionCard, SimBar, SimPanel } from "./SimulationUI";
import { useSimulation } from "./useSimulation";
import { getProject, saveProjectXml, type Project } from "@/features/projects/repository";
import { validateBpmnXml, type ValidationIssue } from "@/features/bpmn/validator";
import { setTranslateLang, translateModule } from "@/features/bpmn/translate";

type SaveStatus = "saved" | "saving" | "unsaved" | "failed";
const STATUS_KEY: Record<SaveStatus, Key> = { saved: "saved", saving: "saving", unsaved: "unsaved", failed: "saveFailed" };

const ELEMENTS: { type: string; label: Key; icon: string; def?: string }[] = [
  { type: "bpmn:StartEvent", label: "start", icon: "bpmn-icon-start-event-none" },
  { type: "bpmn:Task", label: "task", icon: "bpmn-icon-task" },
  { type: "bpmn:ExclusiveGateway", label: "gateway", icon: "bpmn-icon-gateway-xor" },
  { type: "bpmn:ParallelGateway", label: "gatewayAnd", icon: "bpmn-icon-gateway-parallel" },
  { type: "bpmn:EndEvent", label: "end", icon: "bpmn-icon-end-event-none" },
  { type: "bpmn:SendTask", label: "sendTask", icon: "bpmn-icon-send-task" },
  { type: "bpmn:ReceiveTask", label: "receiveTask", icon: "bpmn-icon-receive-task" },
  { type: "bpmn:IntermediateCatchEvent", label: "msgEvent", icon: "bpmn-icon-intermediate-event-catch-message", def: "bpmn:MessageEventDefinition" },
  { type: "bpmn:Participant", label: "pool", icon: "bpmn-icon-participant" },
];

/* eslint-disable @typescript-eslint/no-explicit-any */
function describe(el: any): Selected | null {
  const bo = el?.businessObject;
  if (!bo) return null;
  const s: Selected = { id: el.id, type: el.type, name: bo.name ?? "", doc: bo.documentation?.[0]?.text ?? "" };
  if (el.type === "bpmn:SequenceFlow" && bo.sourceRef?.$type === "bpmn:ExclusiveGateway") {
    s.xorFlow = { body: bo.conditionExpression?.body ?? "", isDefault: bo.sourceRef.default === bo };
  }
  return s;
}

function download(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function BpmnEditor({ projectId }: { projectId: string }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement>(null);
  const modeler = useRef<any>(null);
  const dirty = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const checkTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const marked = useRef(new Map<string, string>());
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [sel, setSel] = useState<Selected | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"props" | "valid" | "sim">("props");
  const { requestSync } = useSync();
  const sim = useSimulation(modeler);
  const refreshFromXml = sim.refreshFromXml;
  const simReset = useRef(sim.reset);
  useEffect(() => { simReset.current = sim.reset; });
  const [issues, setIssues] = useState<ValidationIssue[] | null>(null);

  useEffect(() => { getProject(projectId).then(setProject).catch(() => setProject(null)); }, [projectId]);
  useEffect(() => { setTranslateLang(lang); }, [lang]);

  const save = useCallback(async () => {
    const m = modeler.current;
    if (!m) return;
    clearTimeout(saveTimer.current);
    dirty.current = false;
    setStatus("saving");
    try {
      const { xml } = await m.saveXML({ format: true });
      await saveProjectXml(projectId, xml);
      requestSync(projectId);
      if (!dirty.current) setStatus("saved");
    } catch {
      dirty.current = true;
      setStatus("failed");
    }
  }, [projectId, requestSync]);

  const runValidation = useCallback(async () => {
    const m = modeler.current;
    if (!m) return;
    try {
      const { xml } = await m.saveXML();
      const list = await validateBpmnXml(xml);
      if (modeler.current !== m) return;
      setIssues(list);
      refreshFromXml(xml);
      const canvas = m.get("canvas");
      const registry = m.get("elementRegistry");
      for (const [id, cls] of marked.current) { try { canvas.removeMarker(id, cls); } catch {} }
      marked.current.clear();
      for (const i of list) {
        if (!i.elementId || i.level === "info" || !registry.get(i.elementId)) continue;
        const cls = i.level === "error" ? "has-error" : "has-warning";
        if (marked.current.get(i.elementId) === "has-error") continue;
        marked.current.set(i.elementId, cls);
        canvas.addMarker(i.elementId, cls);
      }
    } catch { /* validasi tidak boleh mengganggu pengeditan */ }
  }, [refreshFromXml]);

  useEffect(() => {
    if (!project || !hostRef.current) return;
    let cancelled = false;
    const m: any = new BpmnModeler({ container: hostRef.current, additionalModules: [translateModule] });
    modeler.current = m;
    m.importXML(project.bpmnXml)
      .then(() => { if (!cancelled) { m.get("canvas").zoom("fit-viewport", "auto"); void runValidation(); } })
      .catch((e: Error) => { if (!cancelled) setErr(e.message); });
    m.on("commandStack.changed", () => {
      dirty.current = true;
      setStatus("unsaved");
      simReset.current("edit");
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void save(), 1500);
      clearTimeout(checkTimer.current);
      checkTimer.current = setTimeout(() => void runValidation(), 900);
    });
    m.on("selection.changed", ({ newSelection }: any) => setSel(describe(newSelection[0])));
    m.on("element.changed", ({ element }: any) => setSel((s) => (s && s.id === element.id ? describe(element) : s)));
    const marks = marked.current;
    return () => { cancelled = true; clearTimeout(saveTimer.current); clearTimeout(checkTimer.current); marks.clear(); m.destroy(); modeler.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, save, runValidation]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const startCreate = (ev: React.MouseEvent, type: string, def?: string) => {
    const m = modeler.current;
    if (!m) return;
    const f = m.get("elementFactory");
    m.get("create").start(ev.nativeEvent, type === "bpmn:Participant" ? f.createParticipantShape(true) : f.createShape(def ? { type, eventDefinitionType: def } : { type }));
  };
  const zoom = (f: number) => { const c = modeler.current?.get("canvas"); if (c) c.zoom(c.zoom() * f); };
  const fit = () => modeler.current?.get("canvas").zoom("fit-viewport", "auto");
  const baseName = project?.name ?? "diagram";
  const exportXml = async () => download(new Blob([(await modeler.current.saveXML({ format: true })).xml], { type: "application/xml" }), `${baseName}.bpmn`);
  const exportSvg = async () => download(new Blob([(await modeler.current.saveSVG()).svg], { type: "image/svg+xml" }), `${baseName}.svg`);
  const goBack = async () => { if (dirty.current) await save(); router.push("/"); };
  const play = async () => { setTab("sim"); if ((await sim.start()) === "blocked") setTab("valid"); };
  const checkNow = async () => { setTab("valid"); setIssues(null); await runValidation(); };
  const focusElement = (id: string) => {
    const m = modeler.current;
    const el = m?.get("elementRegistry").get(id);
    if (!el) return;
    m.get("selection").select(el);
    m.get("canvas").scrollToElement(el);
  };

  const withEl = (fn: (m: any, el: any) => void) => {
    const m = modeler.current;
    const el = m && sel ? m.get("elementRegistry").get(sel.id) : null;
    if (el) fn(m, el);
  };
  const actions: PanelActions = {
    setName: (v) => withEl((m, el) => { if (v !== (el.businessObject.name ?? "")) m.get("modeling").updateLabel(el, v); }),
    setDoc: (v) => withEl((m, el) => {
      if (v === (el.businessObject.documentation?.[0]?.text ?? "")) return;
      m.get("modeling").updateProperties(el, { documentation: v ? [m.get("bpmnFactory").create("bpmn:Documentation", { text: v })] : [] });
    }),
    setCondition: (body) => withEl((m, el) =>
      m.get("modeling").updateProperties(el, { conditionExpression: body ? m.get("bpmnFactory").create("bpmn:FormalExpression", { body }) : undefined })),
    setDefault: (on) => withEl((m, el) => {
      const gateway = m.get("elementRegistry").get(el.businessObject.sourceRef.id);
      m.get("modeling").updateProperties(gateway, { default: on ? el.businessObject : undefined });
      if (on && el.businessObject.conditionExpression) m.get("modeling").updateProperties(el, { conditionExpression: undefined });
      setSel(describe(el));
    }),
  };

  const tb = "rounded-md px-2.5 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10";
  const statusColor = { saved: "text-emerald-300", saving: "text-amber-300", unsaved: "text-amber-300", failed: "text-red-300" }[status];
  const errors = issues?.filter((i) => i.level === "error").length ?? 0;
  const warnings = issues?.filter((i) => i.level === "warning").length ?? 0;
  const tabCls = (on: boolean) => `flex-1 border-b-2 px-1 py-2 text-[11px] font-semibold uppercase tracking-wide ${on ? "border-amber-400 text-[#14213d]" : "border-transparent text-slate-400 hover:text-slate-600"}`;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-wrap items-center gap-1 bg-[#14213d] px-3 py-2 text-white">
        <button className={tb} onClick={goBack}>← {t("back")}</button>
        <span className="mx-3 max-w-[22ch] truncate text-sm font-semibold">{project?.name}</span>
        <button className={tb} onClick={() => modeler.current?.get("commandStack").undo()}>↶ {t("undo")}</button>
        <button className={tb} onClick={() => modeler.current?.get("commandStack").redo()}>↷ {t("redo")}</button>
        <span className="mx-2 h-5 w-px bg-white/20" />
        <button className={tb} onClick={() => zoom(1 / 1.25)}>− {t("zoomOut")}</button>
        <button className={tb} onClick={() => zoom(1.25)}>+ {t("zoomIn")}</button>
        <button className={tb} onClick={fit}>⤢ {t("fit")}</button>
        <span className="mx-2 h-5 w-px bg-white/20" />
        <button className={`${tb} bg-amber-400/90 !text-[#14213d] font-semibold hover:!bg-amber-300`} onClick={() => void checkNow()}>✓ {t("validate")}</button>
        <span className="flex-1" />
        <span className="mr-3"><SyncBadge /></span>
        <span className={`mr-3 text-xs ${statusColor}`} role="status">● {t(STATUS_KEY[status])}</span>
        <button className={`${tb} bg-white/10`} onClick={() => void save()}>{t("save")}</button>
        <button className={tb} onClick={() => void exportXml()}>⇩ {t("exportXml")}</button>
        <button className={tb} onClick={() => void exportSvg()}>⇩ {t("exportSvg")}</button>
        <span className="ml-2"><LangSwitch /></span>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-28 flex-col gap-1 overflow-y-auto bg-[#1b2c4f] p-2 text-white">
          <div className="px-1 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-white/50">{t("palette")}</div>
          {ELEMENTS.map((e) => (
            <button key={e.type} onMouseDown={(ev) => startCreate(ev, e.type, e.def)} title={t("paletteHint")}
              className="flex cursor-grab flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] hover:bg-white/10 active:cursor-grabbing">
              <span className={`${e.icon} text-2xl`} />{t(e.label)}
            </button>
          ))}
          <div className="my-1 h-px bg-white/15" />
          <button onClick={(ev) => modeler.current?.get("handTool").activateHand(ev.nativeEvent)}
            className="flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] hover:bg-white/10">
            <span className="bpmn-icon-hand-tool text-2xl" />{t("hand")}
          </button>
          <button onClick={(ev) => modeler.current?.get("globalConnect").start(ev.nativeEvent)}
            className="flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] hover:bg-white/10">
            <span className="bpmn-icon-connection-multi text-2xl" />{t("connect")}
          </button>
        </aside>

        <main className="relative min-w-0 flex-1">
          <div ref={hostRef} className="canvas-dots h-full w-full" />
          {project && !err && (
            <>
              {sim.decision && <DecisionCard key={sim.decision.seq} request={sim.decision.request} onSubmit={sim.submitDecision} />}
              <SimBar state={sim.state} paused={sim.paused} speed={sim.speed} blocked={sim.blocked}
                onPlay={() => void play()} onPause={sim.pause} onResume={sim.resume} onReset={() => sim.reset()} onSpeed={sim.setSpeed} />
            </>
          )}
          {(project === undefined || project === null || err) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#faf8f4]/95 text-slate-600">
              {project === undefined && <p>{t("loading")}</p>}
              {project === null && <p>{t("projectNotFound")}</p>}
              {err && <p className="max-w-md text-center text-red-600">{t("loadError")}: {err}</p>}
              {(project === null || err) && <button onClick={() => router.push("/")} className="rounded-lg bg-[#14213d] px-4 py-2 text-sm font-semibold text-white">{t("backToDashboard")}</button>}
            </div>
          )}
        </main>

        <aside className="flex w-72 flex-col border-l border-slate-200 bg-white">
          <div className="flex border-b border-slate-200 px-2" role="tablist">
            <button role="tab" aria-selected={tab === "props"} className={tabCls(tab === "props")} onClick={() => setTab("props")}>{t("properties")}</button>
            <button role="tab" aria-selected={tab === "valid"} className={tabCls(tab === "valid")} onClick={() => setTab("valid")}>
              {t("tabValidation")}
              {errors > 0 && <span className="ml-1 rounded-full bg-red-600 px-1.5 text-[10px] text-white">{errors}</span>}
              {warnings > 0 && <span className="ml-1 rounded-full bg-amber-500 px-1.5 text-[10px] text-white">{warnings}</span>}
            </button>
            <button role="tab" aria-selected={tab === "sim"} className={tabCls(tab === "sim")} onClick={() => setTab("sim")}>{t("tabSimulation")}</button>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {tab === "props" && <PropertiesPanel sel={sel} actions={actions} />}
            {tab === "valid" && <ValidationPanel issues={issues} onSelect={focusElement} />}
            {tab === "sim" && <SimPanel log={sim.log} variables={sim.variables} note={sim.note}
              picker={{ processes: sim.processes, procId: sim.procId, startId: sim.startId, locked: sim.state !== "idle", onProcess: sim.setProcess, onStart: sim.setStart }} />}
          </div>
        </aside>
      </div>
    </div>
  );
}
