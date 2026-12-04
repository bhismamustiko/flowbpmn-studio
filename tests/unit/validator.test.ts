import { describe, it, expect } from "vitest";
import { validateBpmnXml } from "@/features/bpmn/validator";

const NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const wrap = (body: string, extra = "") =>
  `<?xml version="1.0"?><bpmn:definitions ${NS} id="D" targetNamespace="x">${extra}<bpmn:process id="P">${body}</bpmn:process></bpmn:definitions>`;
const flow = (id: string, s: string, t: string, cond?: string) =>
  `<bpmn:sequenceFlow id="${id}" sourceRef="${s}" targetRef="${t}">${cond ? `<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${cond}</bpmn:conditionExpression>` : ""}</bpmn:sequenceFlow>`;
const codes = async (xml: string) => (await validateBpmnXml(xml)).map((i) => i.code);

const LINEAR = `<bpmn:startEvent id="S"/><bpmn:task id="T" name="A"/><bpmn:endEvent id="E"/>${flow("f1", "S", "T")}${flow("f2", "T", "E")}`;
const XOR = (gw: string, fa: string, fb: string) =>
  `<bpmn:startEvent id="S"/><bpmn:exclusiveGateway id="G" name="Cek" ${gw}/><bpmn:task id="A" name="A"/><bpmn:task id="B" name="B"/><bpmn:endEvent id="E"/>` +
  `${flow("f1", "S", "G")}${fa}${fb}${flow("f4", "A", "E")}${flow("f5", "B", "E")}`;

describe("validator BPMN", () => {
  it("alur linear valid tidak memiliki masalah", async () => expect(await validateBpmnXml(wrap(LINEAR))).toEqual([]));

  it("XML rusak dilaporkan sebagai error", async () => {
    expect(await codes("<a")).toEqual(["xmlInvalid"]);
    expect(await codes("halo")).toEqual(["xmlInvalid"]);
  });

  it("proses kosong: tidak ada Start dan End", async () => expect(await codes(wrap(""))).toEqual(expect.arrayContaining(["noStart", "noEnd"])));

  it("jalan buntu dan End tanpa alur masuk memiliki elementId", async () => {
    const issues = await validateBpmnXml(wrap(`<bpmn:startEvent id="S"/><bpmn:task id="T" name="A"/><bpmn:endEvent id="E"/>${flow("f1", "S", "T")}`));
    expect(issues.find((i) => i.code === "noOutgoing")?.elementId).toBe("T");
    expect(issues.find((i) => i.code === "endNoIncoming")?.elementId).toBe("E");
  });

  it("XOR dengan kondisi dan default valid", async () =>
    expect(await validateBpmnXml(wrap(XOR('default="f3"', flow("f2", "G", "A", "x == true"), flow("f3", "G", "B"))))).toEqual([]));

  it("XOR tanpa kondisi sama sekali = mode pilih manual (info, bukan error)", async () => {
    const issues = await validateBpmnXml(wrap(XOR("", flow("f2", "G", "A"), flow("f3", "G", "B"))));
    expect(issues).toEqual([expect.objectContaining({ level: "info", code: "xorManual", elementId: "G" })]);
  });

  it("XOR campuran (sebagian bersyarat, sebagian tidak, tanpa default) ditandai", async () => {
    const c = await codes(wrap(XOR("", flow("f2", "G", "A", "x == true"), flow("f3", "G", "B"))));
    expect(c).toContain("xorMissingCondition");
    expect(c).toContain("xorNoDefault");
  });

  it("proses dengan beberapa Start Event hanya diberi info", async () => {
    const xml = wrap(`<bpmn:startEvent id="S1" name="A"/><bpmn:startEvent id="S2" name="B"/><bpmn:task id="T" name="T"/><bpmn:endEvent id="E"/>${flow("f1", "S1", "T")}${flow("f2", "S2", "T")}${flow("f3", "T", "E")}`);
    expect(await validateBpmnXml(xml)).toEqual([expect.objectContaining({ level: "info", code: "multipleStart", detail: "2" })]);
  });

  it("event perantara (pesan/timer) didukung dan tidak diberi peringatan", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:intermediateCatchEvent id="I" name="Tunggu"><bpmn:messageEventDefinition/></bpmn:intermediateCatchEvent><bpmn:endEvent id="E"/>${flow("f1", "S", "I")}${flow("f2", "I", "E")}`);
    expect(await validateBpmnXml(xml)).toEqual([]);
  });

  it("kondisi dengan format tidak dikenal ditandai", async () =>
    expect(await codes(wrap(XOR('default="f3"', flow("f2", "G", "A", "foo bar baz"), flow("f3", "G", "B"))))).toContain("conditionInvalid"));

  it("elemen tidak didukung simulasi diberi peringatan, bukan error struktur", async () => {
    const xml = wrap(`<bpmn:startEvent id="S"/><bpmn:inclusiveGateway id="PG" name="P"/><bpmn:endEvent id="E"/>${flow("f1", "S", "PG")}${flow("f2", "PG", "E")}`);
    const issues = await validateBpmnXml(xml);
    expect(issues).toEqual([expect.objectContaining({ level: "warning", code: "unsupported", elementId: "PG", type: "InclusiveGateway" })]);
  });

  it("elemen yang tidak terjangkau dari Start ditandai", async () => {
    const xml = wrap(`${LINEAR}<bpmn:task id="X" name="X"/><bpmn:task id="Y" name="Y"/>${flow("f3", "X", "Y")}${flow("f4", "Y", "X")}`);
    const issues = await validateBpmnXml(xml);
    expect(issues.filter((i) => i.code === "unreachable").map((i) => i.elementId).sort()).toEqual(["X", "Y"]);
  });

  it("loop yang terhubung dari Start tetap valid", async () => {
    const body = `<bpmn:startEvent id="S"/><bpmn:task id="C" name="Periksa"/><bpmn:exclusiveGateway id="G" name="Lengkap?" default="f4"/><bpmn:task id="M" name="Lengkapi"/><bpmn:endEvent id="E"/>` +
      `${flow("f1", "S", "C")}${flow("f2", "C", "G")}${flow("f3", "G", "E", "lengkap == true")}${flow("f4", "G", "M")}${flow("f5", "M", "C")}`;
    expect(await validateBpmnXml(wrap(body))).toEqual([]);
  });

  it("proses di dalam Pool dibaca seperti proses biasa", async () => {
    const collab = '<bpmn:collaboration id="C"><bpmn:participant id="Pa" name="Pemohon" processRef="P"/></bpmn:collaboration>';
    expect(await validateBpmnXml(wrap(LINEAR, collab))).toEqual([]);
  });
});
