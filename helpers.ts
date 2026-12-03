const NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
export const wrap = (body: string) => `<?xml version="1.0"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P">${body}</bpmn:process></bpmn:definitions>`;
export const flow = (id: string, s: string, t: string, cond?: string) =>
  `<bpmn:sequenceFlow id="${id}" sourceRef="${s}" targetRef="${t}">${cond ? `<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${cond}</bpmn:conditionExpression>` : ""}</bpmn:sequenceFlow>`;

export const LINEAR = wrap(`<bpmn:startEvent id="S"/><bpmn:task id="T" name="Periksa"/><bpmn:endEvent id="E"/>${flow("f1", "S", "T")}${flow("f2", "T", "E")}`);

/** Start → Gateway "Cek": x==true → A (f2); default → B (f3); keduanya → End */
export const XOR = wrap(
  `<bpmn:startEvent id="S"/><bpmn:exclusiveGateway id="G" name="Cek" default="f3"/><bpmn:task id="A" name="A"/><bpmn:task id="B" name="B"/><bpmn:endEvent id="E"/>` +
  `${flow("f1", "S", "G")}${flow("f2", "G", "A", "x == true")}${flow("f3", "G", "B")}${flow("f4", "A", "E")}${flow("f5", "B", "E")}`,
);

/** Loop: Start → Periksa → Gateway; lengkap==true → End; default → Lengkapi → kembali ke Periksa */
export const LOOP = wrap(
  `<bpmn:startEvent id="S"/><bpmn:task id="C" name="Periksa"/><bpmn:exclusiveGateway id="G" name="Lengkap?" default="f4"/><bpmn:task id="M" name="Lengkapi"/><bpmn:endEvent id="E"/>` +
  `${flow("f1", "S", "C")}${flow("f2", "C", "G")}${flow("f3", "G", "E", "lengkap == true")}${flow("f4", "G", "M")}${flow("f5", "M", "C")}`,
);
