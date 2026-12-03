import type { Lang } from "@/lib/i18n/dict";

const ID: Record<string, string> = {
  "Add lane above": "Tambah lane di atas",
  "Add lane below": "Tambah lane di bawah",
  "Add text annotation": "Tambah catatan",
  "Append compensation activity": "Tambah aktivitas kompensasi",
  "Append end event": "Tambah End Event",
  "Append gateway": "Tambah gateway",
  "Append intermediate/boundary event": "Tambah event perantara",
  "Append receive task": "Tambah receive task",
  "Append task": "Tambah task",
  "Change element": "Ubah jenis elemen",
  "Connect to other element": "Sambungkan ke elemen lain",
  "Connect using association": "Sambungkan dengan asosiasi",
  "Delete": "Hapus",
  "Divide into three lanes": "Bagi menjadi tiga lane",
  "Divide into two lanes": "Bagi menjadi dua lane",
};

let current: Lang = "id";
export const setTranslateLang = (l: Lang) => { current = l; };

function translate(template: string, replacements?: Record<string, string>): string {
  const base = current === "id" ? (ID[template] ?? template) : template;
  return base.replace(/{([^}]+)}/g, (_, k: string) => replacements?.[k] ?? `{${k}}`);
}

/** Modul bpmn-js: menerjemahkan tooltip/context pad bawaan ke bahasa UI aktif. */
export const translateModule = { translate: ["value", translate] };
