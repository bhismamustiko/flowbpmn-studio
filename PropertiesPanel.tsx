"use client";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { OPERATORS, formatCondition, formatValue, parseCondition, type Operator } from "@/features/bpmn/condition";

export interface Selected {
  id: string;
  type: string;
  name: string;
  doc: string;
  /** hanya untuk Sequence Flow yang keluar dari Exclusive Gateway */
  xorFlow?: { body: string; isDefault: boolean };
}
export interface PanelActions {
  setName: (v: string) => void;
  setDoc: (v: string) => void;
  setCondition: (body: string) => void;
  setDefault: (on: boolean) => void;
}

const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200";

function ConditionEditor({ body, onChange }: { body: string; onChange: (b: string) => void }) {
  const { t } = useI18n();
  const parsed = body ? parseCondition(body) : null;
  const [v, setV] = useState(parsed?.variable ?? "");
  const [op, setOp] = useState<Operator>(parsed?.operator ?? "==");
  const [val, setVal] = useState(parsed?.value === undefined ? "" : formatValue(parsed.value));

  const candidate = (nv: string, no: Operator, nval: string) => (no === "isEmpty" ? `${nv.trim()} isEmpty` : `${nv.trim()} ${no} ${nval.trim()}`);
  const invalid = v.trim() !== "" && !parseCondition(candidate(v, op, op === "isEmpty" ? "" : val || "x"));
  const commit = (nv = v, no = op, nval = val) => {
    if (!nv.trim()) { onChange(""); return; }
    if (no !== "isEmpty" && !nval.trim()) return; // belum lengkap: jangan menulis setengah kondisi
    const c = parseCondition(candidate(nv, no, nval));
    if (c) onChange(formatCondition(c));
  };
  const opLabel = (o: Operator) => (o === "contains" ? t("opContains") : o === "isEmpty" ? t("opIsEmpty") : o);

  return (
    <div className="space-y-2">
      {body && !parsed && <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">{t("conditionUnknown").replace("{body}", body)}</p>}
      <label className="block text-xs text-slate-500">{t("variable")}
        <input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => commit()} aria-invalid={invalid}
          className={`${input} ${invalid ? "border-red-400" : ""}`} placeholder="dokumenLengkap" />
      </label>
      <label className="block text-xs text-slate-500">{t("operator")}
        <select value={op} onChange={(e) => { const no = e.target.value as Operator; setOp(no); commit(v, no, val); }} className={input}>
          {OPERATORS.map((o) => <option key={o} value={o}>{opLabel(o)}</option>)}
        </select>
      </label>
      {op !== "isEmpty" && (
        <label className="block text-xs text-slate-500">{t("value")}
          <input value={val} onChange={(e) => setVal(e.target.value)} onBlur={() => commit()} className={input} placeholder="true" />
        </label>
      )}
      <p className="text-[11px] text-slate-400">{t("conditionHint")}</p>
    </div>
  );
}

export default function PropertiesPanel({ sel, actions }: { sel: Selected | null; actions: PanelActions }) {
  const { t } = useI18n();
  if (!sel) return <p className="text-sm text-slate-500">{t("noSelection")}</p>;
  return (
    <div className="space-y-4 text-sm">
      <div>
        <div className="text-xs text-slate-500">{t("elementType")}</div>
        <div className="font-medium text-[#14213d]">{sel.type.replace("bpmn:", "")}</div>
        <div className="text-xs text-slate-400">{sel.id}</div>
      </div>
      <label className="block text-xs text-slate-500">{t("elementName")}
        <input key={sel.id + sel.name} defaultValue={sel.name} onBlur={(e) => actions.setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className={input} />
      </label>
      <label className="block text-xs text-slate-500">{t("documentation")}
        <textarea key={sel.id + sel.doc} defaultValue={sel.doc} rows={3} onBlur={(e) => actions.setDoc(e.target.value)} className={input} />
      </label>
      {sel.xorFlow && (
        <div className="space-y-3 border-t border-slate-200 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t("condition")}</h3>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={sel.xorFlow.isDefault} onChange={(e) => actions.setDefault(e.target.checked)} className="mt-0.5" />
            <span><span className="font-medium">{t("defaultFlow")}</span><br /><span className="text-xs text-slate-500">{t("defaultFlowHint")}</span></span>
          </label>
          {!sel.xorFlow.isDefault && <ConditionEditor key={sel.id + sel.xorFlow.body} body={sel.xorFlow.body} onChange={actions.setCondition} />}
        </div>
      )}
    </div>
  );
}
