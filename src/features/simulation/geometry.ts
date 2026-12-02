export interface Pt { x: number; y: number }

/** Posisi pada garis berliku (waypoints) untuk progres 0..1, agar token mengikuti bentuk panah. */
export function pointAt(points: Pt[], progress: number): Pt | null {
  if (points.length === 0) return null;
  if (points.length === 1) return points[0];
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  let left = lens.reduce((a, b) => a + b, 0) * Math.min(1, Math.max(0, progress));
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i] || i === lens.length - 1) {
      const t = lens[i] === 0 ? 0 : Math.min(1, left / lens[i]);
      return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
    }
    left -= lens[i];
  }
  return points[points.length - 1];
}
