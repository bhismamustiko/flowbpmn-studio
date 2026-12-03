import { describe, it, expect } from "vitest";
import { formatCondition, parseCondition } from "@/features/bpmn/condition";

describe("kondisi XOR", () => {
  it("membaca boolean, angka, dan teks", () => {
    expect(parseCondition("dokumenLengkap == true")).toEqual({ variable: "dokumenLengkap", operator: "==", value: true });
    expect(parseCondition("umur>=17")).toEqual({ variable: "umur", operator: ">=", value: 17 });
    expect(parseCondition('kota contains "Jakarta Barat"')).toEqual({ variable: "kota", operator: "contains", value: "Jakarta Barat" });
    expect(parseCondition("nama isEmpty")).toEqual({ variable: "nama", operator: "isEmpty" });
  });
  it("menolak format yang tidak dikenal atau tidak lengkap", () => {
    for (const bad of ["foo bar baz", "", "x ==", "1abc == 2", "x isEmpty 3", "alert(1)"]) expect(parseCondition(bad)).toBeNull();
  });
  it("format lalu baca kembali menghasilkan nilai yang sama (termasuk teks 'true')", () => {
    for (const c of [
      { variable: "a", operator: "==" as const, value: true },
      { variable: "a", operator: "!=" as const, value: "true" },
      { variable: "b", operator: "<" as const, value: 3.5 },
      { variable: "c", operator: "contains" as const, value: "dua kata" },
      { variable: "d", operator: "isEmpty" as const },
    ]) expect(parseCondition(formatCondition(c))).toEqual(c);
  });
});
