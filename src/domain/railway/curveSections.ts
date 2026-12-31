import type { AdaptiveCurvatureSample } from "./adaptiveCurvature.js";
import type { CurvatureFitResult } from "./curvatureFit.js";

type CurveFit = Extract<CurvatureFitResult, { kind: "curve" }>;
type CurveSample = AdaptiveCurvatureSample & { fit: CurveFit };

export interface CircularCurveSectionOptions {
  minSamples: number;
  minLengthM: number;
  maxGapM: number;
  radiusRatioLimit: number;
  minConsistentSamples: number;
}

export const DEFAULT_CIRCULAR_CURVE_SECTION_OPTIONS:
  Readonly<CircularCurveSectionOptions> = {
    minSamples: 3,
    minLengthM: 30,
    maxGapM: 150,
    radiusRatioLimit: 1.25,
    minConsistentSamples: 1,
  };

export interface CircularCurveSection {
  kind: "circular-curve";
  startCoordinateIndex: number;
  endCoordinateIndex: number;
  startOffsetM: number;
  endOffsetM: number;
  lengthM: number;
  radiusM: number;
  curvaturePerM: number;
  direction: "left" | "right";
  minEstimatedRadiusM: number;
  maxEstimatedRadiusM: number;
  sampleCount: number;
  consistentSampleCount: number;
  maxSampleRmsErrorM: number;
  maxSampleResidualM: number;
}

function isCurveSample(
  sample: AdaptiveCurvatureSample,
): sample is CurveSample {
  return sample.fit.kind === "curve" &&
    Number.isFinite(sample.fit.radiusM) &&
    sample.fit.radiusM > 0 &&
    (sample.agreement === "consistent" ||
      sample.agreement === "single");
}

function weightedMedianRadius(
  samples: readonly CurveSample[],
): number {
  const weighted = samples.map((sample, i) => {
    const before = i > 0
      ? sample.offsetM - samples[i - 1].offsetM
      : 0;
    const after = i + 1 < samples.length
      ? samples[i + 1].offsetM - sample.offsetM
      : 0;

    return {
      radiusM: sample.fit.radiusM,
      weight: (before + after) / 2,
    };
  }).sort((a, b) => a.radiusM - b.radiusM);

  const half = (
    samples.at(-1)!.offsetM - samples[0].offsetM
  ) / 2;

  let total = 0;

  for (const entry of weighted) {
    total += entry.weight;
    if (total >= half) return entry.radiusM;
  }

  return weighted.at(-1)!.radiusM;
}

/**
 * 1つのSegmentの曲率サンプルから円曲線候補を抽出する。
 * 入力はSegment固有の座標順。欠損や境界を跨いで補間しない。
 */
export function collectCircularCurveSections(
  samples: readonly AdaptiveCurvatureSample[],
  overrides: Partial<CircularCurveSectionOptions> = {},
): CircularCurveSection[] {
  const options = {
    ...DEFAULT_CIRCULAR_CURVE_SECTION_OPTIONS,
    ...overrides,
  };

  if (
    Object.values(options).some((value) => !Number.isFinite(value)) ||
    !Number.isInteger(options.minSamples) ||
    options.minSamples < 2 ||
    options.minLengthM <= 0 ||
    options.maxGapM <= 0 ||
    options.radiusRatioLimit < 1 ||
    !Number.isInteger(options.minConsistentSamples) ||
    options.minConsistentSamples < 0
  ) {
    throw new Error("Invalid circular curve section options.");
  }

  const sections: CircularCurveSection[] = [];
  let run: CurveSample[] = [];
  let minRadiusM = Infinity;
  let maxRadiusM = 0;

  function flush(): void {
    if (run.length >= options.minSamples) {
      const first = run[0];
      const last = run.at(-1)!;
      const lengthM = last.offsetM - first.offsetM;

      const consistentSampleCount = run.filter(
        (sample) => sample.agreement === "consistent",
      ).length;

      if (
        lengthM >= options.minLengthM &&
        consistentSampleCount >= options.minConsistentSamples
      ) {
        const radiusM = weightedMedianRadius(run);
        const direction = first.fit.direction;

        sections.push({
          kind: "circular-curve",
          startCoordinateIndex: first.coordinateIndex,
          endCoordinateIndex: last.coordinateIndex,
          startOffsetM: first.offsetM,
          endOffsetM: last.offsetM,
          lengthM,
          radiusM,
          curvaturePerM: (direction === "left" ? 1 : -1) / radiusM,
          direction,
          minEstimatedRadiusM: minRadiusM,
          maxEstimatedRadiusM: maxRadiusM,
          sampleCount: run.length,
          consistentSampleCount,
          maxSampleRmsErrorM: run.reduce(
            (max, sample) => Math.max(max, sample.fit.error.rmsM), 0,
          ),
          maxSampleResidualM: run.reduce(
            (max, sample) => Math.max(max, sample.fit.error.maxM), 0,
          ),
        });
      }
    }

    run = [];
    minRadiusM = Infinity;
    maxRadiusM = 0;
  }

  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    const previous = samples[i - 1];

    if (
      !Number.isInteger(sample.coordinateIndex) ||
      sample.coordinateIndex < 0 ||
      !Number.isFinite(sample.offsetM) ||
      sample.offsetM < 0 ||
      (previous && (
        sample.coordinateIndex <= previous.coordinateIndex ||
        sample.offsetM <= previous.offsetM
      ))
    ) {
      throw new Error("Curvature samples must be in geometry order.");
    }

    if (!isCurveSample(sample)) {
      flush();
      continue;
    }

    const last = run.at(-1);

    // 隣接点だけでなく区間全体の半径のばらつきを制限する。
    if (last && (
      sample.coordinateIndex !== last.coordinateIndex + 1 ||
      sample.offsetM - last.offsetM > options.maxGapM ||
      last.fit.direction !== sample.fit.direction ||
      Math.max(maxRadiusM, sample.fit.radiusM) /
        Math.min(minRadiusM, sample.fit.radiusM) > options.radiusRatioLimit
    )) {
      flush();
    }

    run.push(sample);
    minRadiusM = Math.min(minRadiusM, sample.fit.radiusM);
    maxRadiusM = Math.max(maxRadiusM, sample.fit.radiusM);
  }

  flush();
  return sections;
}