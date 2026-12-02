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
import { getProject, saveProjectXml, type Project } from "@/features/projects/repository";

type SaveStatus = "saved" | "saving" | "unsaved" | "failed";
const STATUS_KEY: Record<SaveStatus, Key> = { saved: "saved", saving: "saving", unsaved: "unsaved", failed: "saveFailed" };
interface Selected { id: string; type: string; name: string }

const ELEMENTS: { type: string; label: Key; icon: string }[] = [
  { type: "bpmn:StartEvent", label: "start", icon: "bpmn-icon-start-event-none" },
  { type: "bpmn:Task", label: "task", icon: "bpmn-icon-task" },
  { type: "bpmn:ExclusiveGateway", label: "gateway", icon: "bpmn-icon-gateway-xor" },
  { type: "bpmn:EndEvent", label: "end", icon: "bpmn-icon-end-event-none" },
];

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function BpmnEditor({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement>(null);
  const modeler = useRef<any>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [sel, setSel] = useState<Selected | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => { getProject(projectId).then(setProject).catch(() => setProject(null)); }, [projectId]);

  const save = useCallback(async () => {
    const m = modeler.current;
    if (!m) return;
    clearTimeout(timer.current);
    dirty.current = false;
    setStatus("saving");
    try {
      const { xml } = await m.saveXML({ format: true });
      await saveProjectXml(projectId, xml);
      if (!dirty.current) setStatus("saved");
    } catch {
      dirty.current = true;
      setStatus("failed");
    }
  }, [projectId]);

  useEffect(() => {
    if (!project || !hostRef.current) return;
    let cancelled = false;
    const m: any = new BpmnModeler({ container: hostRef.current });
    modeler.current = m;
    m.importXML(project.bpmnXml)
      .then(() => { if (!cancelled) m.get("canvas").zoom("fit-viewport", "auto"); })
      .catch((e: Error) => { if (!cancelled) setErr(`${e.message}`); });
    m.on("commandStack.changed", () => {
      dirty.current = true;
      setStatus("unsaved");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), 1500);
    });
    m.on("selection.changed", ({ newSelection }: any) => {
      const e = newSelection[0];
      setSel(e?.businessObject ? { id: e.id, type: e.type, name: e.businessObject.name ?? "" } : null);
    });
    m.on("element.changed", ({ element }: any) =>
      setSel((s) => (s && s.id === element.id ? { ...s, name: element.businessObject.name ?? "" } : s)));
    return () => { cancelled = true; clearTimeout(timer.current); m.destroy(); modeler.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, save]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const startCreate = (ev: React.MouseEvent, type: string) => {
    const m = modeler.current;
    if (!m) return;
    m.get("create").start(ev.nativeEvent, m.get("elementFactory").createShape({ type }));
  };
  const zoom = (f: number) => { const c = modeler.current?.get("canvas"); if (c) c.zoom(c.zoom() * f); };
  const fit = () => modeler.current?.get("canvas").zoom("fit-viewport", "auto");
  const exportXml = async () => {
    const { xml } = await modeler.current.saveXML({ format: true });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
    a.download = `${project?.name ?? "diagram"}.bpmn`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const goBack = async () => { if (dirty.current) await save(); router.push("/"); };
  const applyName = (v: string) => {
    const m = modeler.current;
    if (!m || !sel) return;
    const el = m.get("elementRegistry").get(sel.id);
    if (el && v !== sel.name) m.get("modeling").updateLabel(el, v);
  };

  const tb = "rounded-md px-2.5 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10";
  const statusColor = { saved: "text-emerald-300", saving: "text-amber-300", unsaved: "text-amber-300", failed: "text-red-300" }[status];

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-1 bg-[#14213d] px-3 py-2 text-white">
        <button className={tb} onClick={goBack}>← {t("back")}</button>
        <span className="mx-3 max-w-[22ch] truncate text-sm font-semibold">{project?.name}</span>
        <button className={tb} onClick={() => modeler.current?.get("commandStack").undo()}>↶ {t("undo")}</button>
        <button className={tb} onClick={() => modeler.current?.get("commandStack").redo()}>↷ {t("redo")}</button>
        <span className="mx-2 h-5 w-px bg-white/20" />
        <button className={tb} onClick={() => zoom(1 / 1.25)}>− {t("zoomOut")}</button>
        <button className={tb} onClick={() => zoom(1.25)}>+ {t("zoomIn")}</button>
        <button className={tb} onClick={fit}>⤢ {t("fit")}</button>
        <span className="flex-1" />
        <span className={`mr-3 text-xs ${statusColor}`} role="status">● {t(STATUS_KEY[status])}</span>
        <button className={`${tb} bg-white/10`} onClick={() => void save()}>{t("save")}</button>
        <button className={tb} onClick={() => void exportXml()}>⇩ {t("exportXml")}</button>
        <span className="ml-2"><LangSwitch /></span>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-28 flex-col gap-1 bg-[#1b2c4f] p-2 text-white">
          <div className="px-1 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-white/50">{t("palette")}</div>
          {ELEMENTS.map((e) => (
            <button key={e.type} onMouseDown={(ev) => startCreate(ev, e.type)} title={t("paletteHint")}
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
          {(project === undefined || project === null || err) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#faf8f4]/95 text-slate-600">
              {project === undefined && <p>{t("loading")}</p>}
              {project === null && <p>{t("projectNotFound")}</p>}
              {err && <p className="max-w-md text-center text-red-600">{t("loadError")}: {err}</p>}
              {(project === null || err) && <button onClick={() => router.push("/")} className="rounded-lg bg-[#14213d] px-4 py-2 text-sm font-semibold text-white">{t("backToDashboard")}</button>}
            </div>
          )}
        </main>

        <aside className="w-64 border-l border-slate-200 bg-white p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t("properties")}</h2>
          {sel ? (
            <div className="mt-4 space-y-4 text-sm">
              <div>
                <div className="text-xs text-slate-500">{t("elementType")}</div>
                <div className="font-medium text-[#14213d]">{sel.type.replace("bpmn:", "")}</div>
                <div className="text-xs text-slate-400">{sel.id}</div>
              </div>
              {!sel.type.includes("Participant") && (
                <label className="block">
                  <span className="text-xs text-slate-500">{t("elementName")}</span>
                  <input key={sel.id + sel.name} defaultValue={sel.name}
                    onBlur={(e) => applyName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200" />
                </label>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">{t("noSelection")}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
