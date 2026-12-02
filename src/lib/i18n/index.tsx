"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { dict, type Key, type Lang } from "./dict";

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (k: Key, params?: Record<string, string | number>) => string }
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setL] = useState<Lang>("id");
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("flowbpmn-lang"); } catch {}
    const next: Lang = saved === "id" || saved === "en" ? saved : navigator.language.startsWith("en") ? "en" : "id";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setL(next);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = (l: Lang) => {
    setL(l);
    try { localStorage.setItem("flowbpmn-lang", l); } catch {}
  };
  return <I18nContext.Provider value={{ lang, setLang, t: (k, params) => Object.entries(params ?? {}).reduce((out, [n, v]) => out.replaceAll(`{${n}}`, String(v)), dict[lang][k] as string) }}>{children}</I18nContext.Provider>;
}

export function useI18n(): Ctx {
  const c = useContext(I18nContext);
  if (!c) throw new Error("useI18n must be used inside I18nProvider");
  return c;
}
