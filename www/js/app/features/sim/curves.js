/* Age curves from ages.json: linear or step interpolation by age in days, and day ranges. */

export function interp(curve, x) {
  const p = curve.points;
  if (!p || !p.length) return 0;
  if (x <= p[0][0]) return p[0][1];
  const last = p[p.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < p.length; i++) {
    if (x < p[i][0]) {
      const [x0, y0] = p[i - 1], [x1, y1] = p[i];
      if (curve.interp === "step") return y0;
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return last[1];
}

export const inRanges = (curve, x) => !!curve.ranges && curve.ranges.some(([a, b]) => x >= a && x <= b);
