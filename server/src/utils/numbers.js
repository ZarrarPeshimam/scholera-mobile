export const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

export const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
