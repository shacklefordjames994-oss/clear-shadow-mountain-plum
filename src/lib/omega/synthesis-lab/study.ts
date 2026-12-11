import { mulberry32 } from "./engine.ts";
import { runMetropolis, type McmcRun } from "./mcmc.ts";
import { estimatorAudit, gaussianBumpIntegral, integrand, monteCarloComparison } from "./monte-carlo.ts";
import { randomizedSobolMeans, sobolPoint, starDiscrepancy } from "./sobol.ts";

export const PREREGISTERED_CALIBRATION = {
  coverageLow: 0.7,
  coverageHigh: 1,
  seRatioLow: 0.5,
  seRatioHigh: 2,
  z: 1.96,
};

export interface IntegrationStudy {
  pathway: "MONTE_CARLO_INTEGRATION";
  audit: ReturnType<typeof estimatorAudit>;
  calibration: {
    seeds: number;
    samples: number;
    rootMeanSquareError: number;
    meanStandardError: number;
    seRatio: number;
    coverage: number;
    status: "PASS" | "FAIL";
    note: string;
  };
  dimensions: Array<{
    dimensions: number;
    peak: number;
    analytic: number;
    crudeError: number;
    sobolError: number;
    sobolStandardError: null;
    shiftedSobolError: number;
    shiftedSobolStandardError: number;
  }>;
  discrepancy: {
    vanDerCorput: number;
    sobolFirstCoordinate: number;
    uniform: number;
    note: string;
  };
  physicalCrossSection: {
    status: "BLOCKED";
    differentialCrossSection: null;
    phaseSpaceMeasure: null;
    units: null;
    model: null;
    reason: string;
  };
  mcmc: McmcRun;
  notInstalled: string[];
}

export function integrationStudy(seed: number): IntegrationStudy {
  const audit = estimatorAudit(seed, 64);
  const calibration = calibrate(seed);
  const dimensions = [
    [1, 8],
    [1, 40],
    [2, 8],
    [2, 40],
    [4, 8],
    [4, 40],
  ].map(([dimensions, peak]) => dimensionCase(seed, dimensions, peak));
  const count = 128;
  const low = Array.from({ length: count }, (_, index) => sobolPoint(index + 1, 1)[0]);
  const uniform = Array.from({ length: count }, mulberry32(seed + 3));
  return {
    pathway: "MONTE_CARLO_INTEGRATION",
    audit,
    calibration,
    dimensions,
    discrepancy: {
      vanDerCorput: starDiscrepancy(low),
      sobolFirstCoordinate: starDiscrepancy(low),
      uniform: starDiscrepancy(uniform),
      note: "One-dimensional star discrepancy. The first Sobol coordinate is the van der Corput sequence, so those two numbers match.",
    },
    physicalCrossSection: {
      status: "BLOCKED",
      differentialCrossSection: null,
      phaseSpaceMeasure: null,
      units: null,
      model: null,
      reason: "No validated differential cross section, phase-space measure, units, or model is bound. This integral is not a physical cross section.",
    },
    mcmc: runMetropolis(seed),
    notInstalled: monteCarloComparison(seed, 32).notInstalled,
  };
}

function calibrate(seed: number) {
  const samples = 160;
  const seeds = 20;
  const analytic = gaussianBumpIntegral(50);
  const errors: number[] = [];
  const bars: number[] = [];
  for (let index = 0; index < seeds; index += 1) {
    const rand = mulberry32(seed + index * 17);
    const values = Array.from({ length: samples }, () => integrand(rand()));
    const estimate = values.reduce((sum, value) => sum + value, 0) / samples;
    const center = estimate;
    const variance = values.reduce((sum, value) => sum + (value - center) ** 2, 0) / (samples - 1);
    const standardError = Math.sqrt(variance / samples);
    errors.push(estimate - analytic);
    bars.push(standardError);
  }
  const rootMeanSquareError = Math.sqrt(errors.reduce((sum, value) => sum + value ** 2, 0) / errors.length);
  const meanStandardError = bars.reduce((sum, value) => sum + value, 0) / bars.length;
  const seRatio = rootMeanSquareError / meanStandardError;
  const covered = errors.filter((error, index) => Math.abs(error) <= PREREGISTERED_CALIBRATION.z * bars[index]).length / errors.length;
  const status: "PASS" | "FAIL" =
    covered >= PREREGISTERED_CALIBRATION.coverageLow &&
    covered <= PREREGISTERED_CALIBRATION.coverageHigh &&
    seRatio >= PREREGISTERED_CALIBRATION.seRatioLow &&
    seRatio <= PREREGISTERED_CALIBRATION.seRatioHigh
      ? "PASS"
      : "FAIL";
  return {
    seeds,
    samples,
    rootMeanSquareError,
    meanStandardError,
    seRatio,
    coverage: covered,
    status,
    note: "Preregistered bands were fixed in source before this run. A pass is calibration of the crude error bar, not a physical measurement.",
  };
}

function dimensionCase(seed: number, dimensions: number, peak: number) {
  const analytic = gaussianBumpIntegral(peak) ** dimensions;
  const count = 128;
  const rand = mulberry32(seed + dimensions * 100 + peak);
  let crude = 0;
  for (let index = 0; index < count; index += 1) {
    const point = Array.from({ length: dimensions }, () => rand());
    crude += peaked(point, peak);
  }
  crude /= count;
  let sobol = 0;
  for (let index = 1; index <= count; index += 1) sobol += peaked(sobolPoint(index, dimensions), peak);
  sobol /= count;
  const shifted = randomizedSobolMeans(dimensions, count, 8, seed + 90 + dimensions, (point) => peaked(point, peak));
  return {
    dimensions,
    peak,
    analytic,
    crudeError: Math.abs(crude - analytic),
    sobolError: Math.abs(sobol - analytic),
    sobolStandardError: null as null,
    shiftedSobolError: Math.abs(shifted.estimate - analytic),
    shiftedSobolStandardError: shifted.standardError,
  };
}

function peaked(point: number[], peak: number) {
  let radius = 0;
  for (const value of point) radius += (value - 0.5) ** 2;
  return Math.exp(-peak * radius);
}
