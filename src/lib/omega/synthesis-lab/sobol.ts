import { mulberry32 } from "./engine.ts";

const BITS = 20;

const SPECS = [
  { degree: 1, a: 0, initial: [1] },
  { degree: 2, a: 1, initial: [1, 3] },
  { degree: 3, a: 1, initial: [1, 3, 1] },
];

const cache = new Map<number, Uint32Array>();

export function sobolPoint(index: number, dimensions: number) {
  if (index < 1 || dimensions < 1 || dimensions > 4) throw new Error("Sobol domain");
  const point: number[] = [];
  const scale = 2 ** BITS;
  for (let dimension = 0; dimension < dimensions; dimension += 1) {
    const directions = directionIntegers(dimension);
    let value = 0;
    let bits = index;
    let place = 1;
    while (bits > 0) {
      if (bits & 1) value ^= directions[place];
      bits >>>= 1;
      place += 1;
    }
    point.push(value / scale);
  }
  return point;
}

export function starDiscrepancy(points: number[]) {
  const sorted = points.filter((point) => point > 0 && point < 1).sort((left, right) => left - right);
  const count = sorted.length;
  let gap = 0;
  for (let index = 0; index < count; index += 1) {
    gap = Math.max(gap, Math.abs((index + 1) / count - sorted[index]), Math.abs(sorted[index] - index / count));
  }
  return gap;
}

export function randomizedSobolMeans(dimensions: number, points: number, replicates: number, seed: number, evaluate: (point: number[]) => number) {
  const rand = mulberry32(seed);
  const estimates: number[] = [];
  for (let replicate = 0; replicate < replicates; replicate += 1) {
    const shift = Array.from({ length: dimensions }, () => rand());
    let sum = 0;
    for (let index = 1; index <= points; index += 1) {
      const point = sobolPoint(index, dimensions).map((value, axis) => (value + shift[axis]) % 1);
      sum += evaluate(point);
    }
    estimates.push(sum / points);
  }
  const center = estimates.reduce((sum, value) => sum + value, 0) / estimates.length;
  const variance = estimates.reduce((sum, value) => sum + (value - center) ** 2, 0) / (estimates.length - 1);
  return {
    estimate: center,
    standardError: Math.sqrt(variance / estimates.length),
    replicates,
    note: "The error bar is the spread across random shifts. It is not an IID bar on one Sobol point set.",
  };
}

function directionIntegers(dimension: number) {
  const cached = cache.get(dimension);
  if (cached) return cached;
  const m = new Array<number>(BITS + 1).fill(0);
  if (dimension === 0) {
    for (let index = 1; index <= BITS; index += 1) m[index] = 1;
  } else {
    const spec = SPECS[dimension - 1];
    if (!spec) throw new Error("Sobol dimension");
    for (let index = 1; index <= spec.degree; index += 1) m[index] = spec.initial[index - 1];
    for (let index = spec.degree + 1; index <= BITS; index += 1) {
      let value = (m[index - spec.degree] << spec.degree) ^ m[index - spec.degree];
      for (let term = 1; term < spec.degree; term += 1) {
        if ((spec.a >> (term - 1)) & 1) value ^= m[index - term] << term;
      }
      m[index] = value >>> 0;
    }
  }
  const directions = new Uint32Array(BITS + 1);
  for (let index = 1; index <= BITS; index += 1) directions[index] = (m[index] << (BITS - index)) >>> 0;
  cache.set(dimension, directions);
  return directions;
}
