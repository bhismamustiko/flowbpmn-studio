import type { AiElement, AiFlow, AiProcess } from "./schema";

const SIZE = { start: { w: 36, h: 36 }, end: { w: 36, h: 36 }, task: { w: 100, h: 80 }, gateway: { w: 50, h: 50 } } as const;
const LAYER_W = 190, ROW_H = 110, LANE_PAD = 40, POOL_X = 30, POOL_Y = 30, LABEL_W = 30;
const TAG = { start: "startEvent", task: "task", gateway: "exclusiveGateway", end: "endEvent" } as const;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
interface Pt { x: number; y: number }
interface Box { x: number; y: number; w: number; h: number; cx: number; cy: number }

export interface Built { xml: string; stats: { elements: number; flows: number; actors: number }; boxes: Record<string, Box>; lanes: { name: string; y: number; h: number }[] }

/** Mengubah proses hasil AI menjadi BPMN XML lengkap dengan tata letak otomatis (kolom per langkah, lane per pelaksana). */
export function processToBpmn(p: AiProcess): Built {
  const out = new Map<string, AiFlow[]>();
  const inc = new Map<string, AiFlow[]>();
  for (const f of p.flows) { (out.get(f.from) ?? out.set(f.from, []).get(f.from)!).push(f); (inc.get(f.to) ?? inc.set(f.to, []).get(f.to)!).push(f); }

  // alur balik (loop) dicari lewat DFS agar sisanya membentuk DAG untuk menentukan kolom
  const back = new Set<AiFlow>();
  const state: Record<string, number> = {};
  const dfs = (id: string) => { state[id] = 1; for (const f of out.get(id) ?? []) { if (state[f.to] === 1) back.add(f); else if (!state[f.to]) dfs(f.to); } state[id] = 2; };
  p.elements.filter((e) => e.type === "start").forEach((e) => !state[e.id] && dfs(e.id));
  p.elements.forEach((e) => !state[e.id] && dfs(e.id));

  const layer: Record<string, number> = {};
  const L = (id: string): number => (layer[id] ??= Math.max(0, ...(inc.get(id) ?? []).filter((f) => !back.has(f)).map((f) => L(f.from) + 1)));
  p.elements.forEach((e) => L(e.id));
  const order = [...p.elements].sort((a, b) => layer[a.id] - layer[b.id]);

  const useLanes = p.actors.length >= 2;
  const lane: Record<string, number> = {};
  for (const e of order) {
    const own = e.actor ? p.actors.findIndex((a) => a.toLowerCase() === e.actor!.toLowerCase()) : -1;
    const src = (inc.get(e.id) ?? []).find((f) => !back.has(f));
    lane[e.id] = !useLanes ? 0 : own >= 0 ? own : src ? lane[src.from] : 0;
  }
  const laneCount = useLanes ? p.actors.length : 1;
  const maxLayer = Math.max(0, ...Object.values(layer));

  const rowOf: Record<string, number> = {};
  const cell = new Map<string, number>();
  const rowsIn: number[] = Array(laneCount).fill(1);
  for (const e of p.elements) {
    const k = `${lane[e.id]}:${layer[e.id]}`;
    const n = cell.get(k) ?? 0;
    cell.set(k, n + 1);
    rowOf[e.id] = n;
    rowsIn[lane[e.id]] = Math.max(rowsIn[lane[e.id]], n + 1);
  }
  const laneH = rowsIn.map((r) => Math.max(140, r * ROW_H + LANE_PAD));
  const laneTop: number[] = [];
  let acc = POOL_Y;
  laneH.forEach((h) => { laneTop.push(acc); acc += h; });

  const x0 = POOL_X + (useLanes ? LABEL_W : 0) + 40;
  const boxes: Record<string, Box> = {};
  for (const e of p.elements) {
    const { w, h } = SIZE[e.type];
    const cx = x0 + layer[e.id] * LAYER_W + 60;
    const cy = laneTop[lane[e.id]] + LANE_PAD / 2 + (rowOf[e.id] + 0.5) * ROW_H;
    boxes[e.id] = { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
  }

  const byId = new Map(p.elements.map((e) => [e.id, e]));
  let backN = 0;
  const route = (f: AiFlow): Pt[] => {
    const s = boxes[f.from], t = boxes[f.to];
    if (back.has(f) || layer[f.to] <= layer[f.from]) {
      const yb = Math.max(s.y + s.h, t.y + t.h) + 35 + backN++ * 12;
      return [{ x: s.cx, y: s.y + s.h }, { x: s.cx, y: yb }, { x: t.cx, y: yb }, { x: t.cx, y: t.y + t.h }];
    }
    if (Math.abs(s.cy - t.cy) < 1) return [{ x: s.x + s.w, y: s.cy }, { x: t.x, y: t.cy }];
    if (byId.get(f.from)!.type === "gateway") {
      const up = t.cy < s.cy;
      return [{ x: s.cx, y: up ? s.y : s.y + s.h }, { x: s.cx, y: t.cy }, { x: t.x, y: t.cy }];
    }
    const xt = t.x - 30;
    return [{ x: s.x + s.w, y: s.cy }, { x: xt, y: s.cy }, { x: xt, y: t.cy }, { x: t.x, y: t.cy }];
  };

  const fid = (i: number) => `Flow_${i + 1}`;
  const nid = (id: string) => `el_${id}`;
  const flowId = new Map(p.flows.map((f, i) => [f, fid(i)]));
  const nodeXml = (e: AiElement) => {
    const ins = (inc.get(e.id) ?? []).map((f) => `<bpmn:incoming>${flowId.get(f)}</bpmn:incoming>`).join("");
    const outs = (out.get(e.id) ?? []).map((f) => `<bpmn:outgoing>${flowId.get(f)}</bpmn:outgoing>`).join("");
    const def = e.type === "gateway" ? (out.get(e.id) ?? []).find((f) => f.isDefault) : undefined;
    return `    <bpmn:${TAG[e.type]} id="${nid(e.id)}"${e.name ? ` name="${esc(e.name)}"` : ""}${def ? ` default="${flowId.get(def)}"` : ""}>${ins}${outs}</bpmn:${TAG[e.type]}>`;
  };
  const flowXml = (f: AiFlow) =>
    `    <bpmn:sequenceFlow id="${flowId.get(f)}"${f.label ? ` name="${esc(f.label)}"` : ""} sourceRef="${nid(f.from)}" targetRef="${nid(f.to)}">` +
    (f.condition ? `<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${esc(f.condition)}</bpmn:conditionExpression>` : "") + `</bpmn:sequenceFlow>`;

  const lanesXml = useLanes
    ? `    <bpmn:laneSet id="LaneSet_1">\n` + p.actors.map((a, i) =>
        `      <bpmn:lane id="Lane_${i + 1}" name="${esc(a)}">${p.elements.filter((e) => lane[e.id] === i).map((e) => `<bpmn:flowNodeRef>${nid(e.id)}</bpmn:flowNodeRef>`).join("")}</bpmn:lane>`).join("\n") + `\n    </bpmn:laneSet>\n`
    : "";

  const poolW = (useLanes ? LABEL_W : 0) + 40 + (maxLayer + 1) * LAYER_W + 40;
  const poolH = laneH.reduce((a, b) => a + b, 0);
  const bounds = (b: { x: number; y: number; w: number; h: number }) => `<dc:Bounds x="${Math.round(b.x)}" y="${Math.round(b.y)}" width="${b.w}" height="${b.h}" />`;
  const shapes: string[] = [];
  if (useLanes) {
    shapes.push(`      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true">${bounds({ x: POOL_X, y: POOL_Y, w: poolW, h: poolH })}</bpmndi:BPMNShape>`);
    p.actors.forEach((_, i) => shapes.push(`      <bpmndi:BPMNShape id="Lane_${i + 1}_di" bpmnElement="Lane_${i + 1}" isHorizontal="true">${bounds({ x: POOL_X + LABEL_W, y: laneTop[i], w: poolW - LABEL_W, h: laneH[i] })}</bpmndi:BPMNShape>`));
  }
  for (const e of p.elements) shapes.push(`      <bpmndi:BPMNShape id="${nid(e.id)}_di" bpmnElement="${nid(e.id)}"${e.type === "gateway" ? ' isMarkerVisible="true"' : ""}>${bounds(boxes[e.id])}</bpmndi:BPMNShape>`);
  const edges = p.flows.map((f) => `      <bpmndi:BPMNEdge id="${flowId.get(f)}_di" bpmnElement="${flowId.get(f)}">${route(f).map((q) => `<di:waypoint x="${Math.round(q.x)}" y="${Math.round(q.y)}" />`).join("")}</bpmndi:BPMNEdge>`);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
${useLanes ? `  <bpmn:collaboration id="Collaboration_1">\n    <bpmn:participant id="Participant_1" name="${esc(p.title)}" processRef="Process_1" />\n  </bpmn:collaboration>\n` : ""}  <bpmn:process id="Process_1" isExecutable="false">
${lanesXml}${p.elements.map(nodeXml).join("\n")}
${p.flows.map(flowXml).join("\n")}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="${useLanes ? "Collaboration_1" : "Process_1"}">
${shapes.join("\n")}
${edges.join("\n")}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
  return { xml, stats: { elements: p.elements.length, flows: p.flows.length, actors: p.actors.length }, boxes, lanes: p.actors.map((a, i) => ({ name: a, y: laneTop[i], h: laneH[i] })) };
}
