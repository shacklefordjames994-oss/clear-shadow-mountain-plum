import { integrand } from "./monte-carlo.ts";
import { mulberry32 } from "./engine.ts";

export interface McmcRun {
  pathway: "DISTRIBUTION_SAMPLING";
  integral: null;
  eventRecord: null;
  steps: number;
  acceptanceRate: number;
  lag1Autocorrelation: number;
  effectiveSampleSize: number;
  sampleMean: number;
  targetMean: 0.5;
  note: string;
}

export function runMetropolis(seed: number, steps = 600): McmcRun {
  const rand = mulberry32(seed);
  const kept: number[] = [];
  let current = 0.5;
  let accepted = 0;
  const burn = 80;
  const total = burn + steps;
  for (let index = 0; index < total; index += 1) {
    const proposal = current + (rand() - 0.5) * 0.25;
    const inside = proposal > 0 && proposal < 1;
    const ratio = inside ? integrand(proposal) / Math.max(integrand(current), 1e-300) : 0;
    if (inside && rand() < Math.min(1, ratio)) {
      current = proposal;
      accepted += 1;
    }
    if (index >= burn) kept.push(current);
  }
  return {
    pathway: "DISTRIBUTION_SAMPLING",
    integral: null,
    eventRecord: null,
    steps: kept.length,
    acceptanceRate: accepted / total,
    lag1Autocorrelation: autocorrelation(kept, 1),
    effectiveSampleSize: effectiveSize(kept),
    sampleMean: kept.reduce((sum, value) => sum + value, 0) / kept.length,
    targetMean: 0.5,
    note: "Correlated draws from the normalized bump. They are not integral weights and not collider events.",
  };
}

function autocorrelation(values: number[], lag: number) {
  const center = values.reduce((sum, value) => sum + value, 0) / values.length;
  let denominator = 0;
  let numerator = 0;
  for (const value of values) denominator += (value - center) ** 2;
  for (let index = lag; index < values.length; index += 1) numerator += (values[index] - center) * (values[index - lag] - center);
  return denominator === 0 ? 0 : numerator / denominator;
}

function effectiveSize(values: number[]) {
  let paired = 0;
  for (let lag = 1; lag < values.length / 4; lag += 2) {
    const couple = autocorrelation(values, lag) + autocorrelation(values, lag + 1);
    if (couple <= 0) break;
    paired += couple;
  }
  return values.length / (1 + 2 * paired);
}
