import { describe, it, expect } from "vitest";
import { parseAiProcess, type AiProcess } from "@/features/ai/schema";
import { MAGANG, MANUAL } from "./ai-fixtures";

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const errs = (raw: unknown) => { const r = parseAiProcess(raw); return r.ok ? [] : r.errors.join(" | "); };

describe("pemeriksaan jawaban AI", () => {
  it("menerima proses yang benar dan mempertahankan kondisi yang terbaca", () => {
    const r = parseAiProcess(MAGANG);
    expect(r.ok).toBe(true);
    const v = (r as { value: AiProcess }).value;
    expect(v.flows.find((f) => f.to === "t3")).toMatchObject({ condition: "berkasLengkap == true", isDefault: false });
    expect(v.flows.find((f) => f.to === "t4")).toMatchObject({ condition: "", isDefault: true });
  });

  it("menolak yang bukan objek, tanpa elemen, atau tanpa alur", () => {
    expect(errs("halo")).toMatch(/JSON object/);
    expect(errs({ elements: [], flows: [] })).toMatch(/elements/);
    expect(errs({ ...clone(MANUAL), flows: [] })).toMatch(/flows/);
  });

  it("menolak id ganda, id berbahaya, dan tipe tak dikenal", () => {
    const dup = clone(MANUAL); dup.elements[1].id = "s";
    expect(errs(dup)).toMatch(/Duplicate/);
    const bad = clone(MANUAL); bad.elements[2].id = '"><script>';
    expect(errs(bad)).toMatch(/Invalid element id/);
    const typ = clone(MANUAL); (typ.elements[2] as { type: string }).type = "parallel";
    expect(errs(typ)).toMatch(/invalid type/);
  });

  it("menolak referensi alur ke elemen yang tidak ada dan alur ke diri sendiri", () => {
    const a = clone(MANUAL); a.flows.push({ from: "a", to: "zzz" } as never);
    expect(errs(a)).toMatch(/does not exist/);
    const b = clone(MANUAL); b.flows.push({ from: "a", to: "a" } as never);
    expect(errs(b)).toMatch(/itself/);
  });

  it("menegakkan aturan Start/End/Task", () => {
    const two = clone(MANUAL); two.elements.push({ id: "s2", type: "start", name: "", actor: null }); two.flows.push({ from: "s2", to: "g" } as never);
    expect(errs(two)).toMatch(/exactly one start/);
    const noEnd = clone(MANUAL); noEnd.elements = noEnd.elements.filter((e) => e.id !== "e"); noEnd.flows = noEnd.flows.filter((f) => f.to !== "e");
    expect(errs(noEnd)).toMatch(/at least one end|no outgoing/);
    const split = clone(MANUAL); split.flows.push({ from: "a", to: "b" } as never);
    expect(errs(split)).toMatch(/Task "a" must have exactly one outgoing/);
    const orphan = clone(MANUAL); orphan.elements.push({ id: "x", type: "task", name: "Yatim", actor: null });
    expect(errs(orphan)).toMatch(/Element "x" has no incoming/);
  });

  it("membatasi jumlah elemen", () => {
    const big = clone(MANUAL);
    for (let i = 0; i < 70; i++) big.elements.push({ id: `x${i}`, type: "task", name: "t", actor: null });
    expect(errs(big)).toMatch(/Too many elements/);
  });

  it("kondisi campuran/tidak terbaca di-reset ke mode pilih manual dengan catatan", () => {
    const m = clone(MAGANG); m.flows[3].condition = "foo bar baz";
    const r = parseAiProcess(m);
    expect(r.ok).toBe(true);
    const ok = r as { value: AiProcess; notes: string[] };
    expect(ok.value.flows.filter((f) => f.from === "g1").every((f) => f.condition === "" && !f.isDefault)).toBe(true);
    expect(ok.notes[0]).toMatch(/chosen manually/);
  });

  it("kondisi pada Task atau gateway non-percabangan dibuang; pelaksana baru ditambahkan; teks dirapikan", () => {
    const m = clone(MAGANG);
    m.flows[1] = { from: "t1", to: "t2", condition: "x == true", default: true } as never;
    m.elements[1].actor = "Kepala  Prodi";
    m.elements[0].name = "  Pengajuan\n  masuk ";
    const v = (parseAiProcess(m) as { value: AiProcess }).value;
    expect(v.flows[1]).toMatchObject({ condition: "", isDefault: false });
    expect(v.actors).toContain("Kepala Prodi");
    expect(v.elements[0].name).toBe("Pengajuan masuk");
  });
});
