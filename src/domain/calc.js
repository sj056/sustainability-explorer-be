// Pure calculation functions. No database, no HTTP: easy to test.
// Conventions (documented in the README and returned by /api/meta):
//  - a missing generation value counts as 0 when adding up
//  - a missing capacity stays missing (null)
//  - relative change is null ("n/a") when the start value is below 0.05 TWh

export const HOURS_PER_YEAR_K = 8.76; // 8760 h / 1000, so TWh / (GW * 8.76) is a fraction
export const MIN_BASE_TWH = 0.05;
export const ADD_UP_TOLERANCE_TWH = 0.1;

export const round = (v, d = 3) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);

export const orZero = (v) => (v === null || v === undefined ? 0 : v);

export const change = (a, b) => orZero(b) - orZero(a);

export function pctChange(a, b) {
  const start = orZero(a);
  if (Math.abs(start) < MIN_BASE_TWH) return null;
  return ((orZero(b) - start) / Math.abs(start)) * 100;
}

export function shareOf(value, demand) {
  return demand > 0 ? (orZero(value) / demand) * 100 : null;
}

/**
 * Average capacity of the previous and the current year, to soften the
 * year-end versus average uncertainty. Falls back to the current year.
 * Returns { value, approx } where approx is true when only one year was used.
 */
export function averageCapacity(capPrev, capNow) {
  const hasPrev = capPrev !== null && capPrev !== undefined;
  const hasNow = capNow !== null && capNow !== undefined;
  if (hasPrev && hasNow) return { value: (capPrev + capNow) / 2, approx: false };
  if (hasNow) return { value: capNow, approx: true };
  return { value: null, approx: true };
}

export function capacityFactor(generationTwh, avgCapacityGw) {
  if (avgCapacityGw === null || avgCapacityGw === undefined || avgCapacityGw <= 0) return null;
  return orZero(generationTwh) / (avgCapacityGw * HOURS_PER_YEAR_K);
}

export function outputPerGw(generationTwh, capacityGw) {
  if (capacityGw === null || capacityGw === undefined || capacityGw <= 0) return null;
  return orZero(generationTwh) / capacityGw;
}

/**
 * Check that fossil + nuclear + renewables + net imports changes add up to the
 * change in demand (demand = generation + net imports, generation = fossil + nuclear + renewables).
 */
export function addsUp({ demand, fossil, nuclear, renewables, netImports }) {
  const sum = fossil + nuclear + renewables + netImports;
  const residual = demand - sum;
  return { sum_of_parts: round(sum), demand_change: round(demand), residual: round(residual), ok: Math.abs(residual) <= ADD_UP_TOLERANCE_TWH };
}

export function summaryStats(values) {
  const v = values.filter((x) => x !== null && x !== undefined);
  if (!v.length) return { min: null, max: null, mean: null };
  return { min: Math.min(...v), max: Math.max(...v), mean: v.reduce((s, x) => s + x, 0) / v.length };
}
