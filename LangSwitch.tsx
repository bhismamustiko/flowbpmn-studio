"use client";
import { useI18n } from "@/lib/i18n";

export default function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-white/20 text-xs font-semibold">
      {(["id", "en"] as const).map((l) => (
        <button key={l} onClick={() => setLang(l)} aria-pressed={lang === l}
          className={`px-2.5 py-1 ${lang === l ? "bg-amber-400 text-[#14213d]" : "text-white/80 hover:bg-white/10"}`}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
