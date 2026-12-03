import { describe, it, expect } from "vitest";
import { dict } from "@/lib/i18n/dict";
import { EMPTY_DIAGRAM, isBpmnXml } from "@/features/bpmn/template";

describe("kamus bahasa", () => {
  it("ID dan EN memiliki kunci yang sama dan tidak ada yang kosong", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.id).sort());
    for (const l of ["id", "en"] as const) for (const v of Object.values(dict[l])) expect(v.trim()).not.toBe("");
  });
});

describe("isBpmnXml", () => {
  it("menerima diagram kosong bawaan", () => expect(isBpmnXml(EMPTY_DIAGRAM)).toBe(true));
  it("menolak teks biasa dan XML non-BPMN", () => {
    expect(isBpmnXml("halo")).toBe(false);
    expect(isBpmnXml("<a><b/></a>")).toBe(false);
    expect(isBpmnXml("")).toBe(false);
  });
  it("menolak XML dengan DOCTYPE/ENTITY (keamanan)", () => {
    expect(isBpmnXml('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>' + EMPTY_DIAGRAM)).toBe(false);
  });
});
