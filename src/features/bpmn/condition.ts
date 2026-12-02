export type Operator = "==" | "!=" | ">" | ">=" | "<" | "<=" | "contains" | "isEmpty";
export const OPERATORS: Operator[] = ["==", "!=", ">", ">=", "<", "<=", "contains", "isEmpty"];
export type CondValue = string | number | boolean;
export interface Condition { variable: string; operator: Operator; value?: CondValue }

const NUM = /^-?\d+(\.\d+)?$/;

function parseValue(raw: string): CondValue {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (NUM.test(s)) return Number(s);
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try { return JSON.parse(s) as string; } catch { return s.slice(1, -1); }
  }
  return s;
}

export function formatValue(v: CondValue): string {
  if (typeof v !== "string") return String(v);
  const ambiguous = v === "true" || v === "false" || NUM.test(v) || v === "" || /[\s"]/.test(v);
  return ambiguous ? JSON.stringify(v) : v;
}

/** Format kondisi XOR yang aman (tanpa eval): `variabel operator nilai`, mis. `dokumenLengkap == true`. */
export function parseCondition(text: string): Condition | null {
  const s = text.trim();
  let m = s.match(/^([A-Za-z_]\w*)\s+isEmpty$/);
  if (m) return { variable: m[1], operator: "isEmpty" };
  m = s.match(/^([A-Za-z_]\w*)\s+contains\s+(.+)$/);
  if (m) return { variable: m[1], operator: "contains", value: parseValue(m[2]) };
  m = s.match(/^([A-Za-z_]\w*)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
  if (m) return { variable: m[1], operator: m[2] as Operator, value: parseValue(m[3]) };
  return null;
}

export function formatCondition(c: Condition): string {
  return c.operator === "isEmpty" ? `${c.variable} isEmpty` : `${c.variable} ${c.operator} ${formatValue(c.value ?? "")}`;
}
