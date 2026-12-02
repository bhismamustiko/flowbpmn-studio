import type { Condition, CondValue } from "@/features/bpmn/condition";

type Val = CondValue | undefined;
const blank = (v: Val) => v === undefined || String(v).trim() === "";
const eq = (a: Val, b: Val) => {
  if (a === undefined || b === undefined) return false;
  return typeof a === typeof b ? a === b : String(a).toLowerCase() === String(b).toLowerCase();
};

/** Mengevaluasi kondisi XOR terhadap nilai variabel. Tanpa eval: hanya operator yang dikenal. */
export function evaluateCondition(c: Condition, vars: Record<string, CondValue>): boolean {
  const a: Val = vars[c.variable];
  switch (c.operator) {
    case "isEmpty": return blank(a);
    case "==": return eq(a, c.value);
    case "!=": return !eq(a, c.value);
    case "contains": return !blank(a) && c.value !== undefined && String(a).toLowerCase().includes(String(c.value).toLowerCase());
    default: {
      if (blank(a) || c.value === undefined) return false;
      const x = Number(a), y = Number(c.value);
      if (Number.isNaN(x) || Number.isNaN(y)) return false;
      return c.operator === ">" ? x > y : c.operator === ">=" ? x >= y : c.operator === "<" ? x < y : x <= y;
    }
  }
}
