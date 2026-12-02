/* eslint-disable @typescript-eslint/no-explicit-any */
declare module "bpmn-moddle" {
  export class BpmnModdle {
    constructor(packages?: Record<string, unknown>);
    fromXML(xml: string): Promise<{ rootElement: any; warnings: unknown[] }>;
  }
}
