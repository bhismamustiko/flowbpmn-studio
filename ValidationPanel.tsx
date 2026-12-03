"use client";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n/dict";
import type { ValidationIssue } from "@/features/bpmn/validator";

const LEVEL = {
  error: { icon: "✖", label: "levelError", cls: "text-red-700 bg-red-50 border-red-200" },
  warning: { icon: "▲", label: "levelWarning", cls: "text-amber-800 bg-amber-50 border-amber-200" },
  info: { icon: "ℹ", label: "levelInfo", cls: "text-slate-700 bg-slate-50 border-slate-200" },
} as const;

export default function ValidationPanel({ issues, onSelect }: { issues: ValidationIssue[] | null; onSelect: (id: string) => void }) {
  const { t } = useI18n();
  if (!issues) return <p className="text-sm text-slate-500">{t("checking")}</p>;
  if (issues.length === 0) return <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">✔ {t("noIssues")}</p>;
  return (
    <ul className="space-y-2">
      {issues.map((i, k) => {
        const L = LEVEL[i.level];
        return (
          <li key={k}>
            <button disabled={!i.elementId} onClick={() => i.elementId && onSelect(i.elementId)}
              className={`w-full rounded-md border p-2 text-left text-xs ${L.cls} ${i.elementId ? "hover:brightness-95" : "cursor-default"}`}>
              <span className="font-semibold">{L.icon} {t(L.label)}</span>
              <span className="mt-0.5 block">{t(`v_${i.code}` as Key, { name: i.name ?? "", type: i.type ?? "", detail: i.detail ?? "" })}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
