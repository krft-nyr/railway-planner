import { projectToLocalMeters } from "./curvature.js";
import {
  fitLineError,
  fitRobustCircle,
} from "./curvatureFitMath.js";
import type { LocalMeterCoordinate } from "./curvature.js";
import type { FitError } from "./curvatureFitMath.js";
import type { RailwayGeometry } from "./geometry.js";
import type { Coordinate } from "./types.js";

export interface CurvatureFitOptions {
  halfWindowM: number;
  minPoints: number;
  minSideM: number;
  maxGapM: number;
  straightToleranceM: number;
  noiseScaleM: number;
  maxRmsErrorM: number;
  maxResidualM: number;
}

export const DEFAULT_CURVATURE_FIT_OPTIONS:
  Readonly<CurvatureFitOptions> = {
    halfWindowM: 200,
    minPoints: 5,
    minSideM: 30,
    maxGapM: 150,
    straightToleranceM: 0.75,
    noiseScaleM: 0.75,
    maxRmsErrorM: 1.5,
    maxResidualM: 4,
  };

type UnavailableReason =
  | "insufficient-points"
  | "insufficient-coverage"
  | "sparse-points"
  | "projection-range"
  | "reversal"
  | "unstable-fit"
  | "mixed-geometry";

export type CurvatureFitResult =
  | {
      kind: "curve";
      radiusM: number;
      curvaturePerM: number;
      direction: "left" | "right";
      error: FitError;
    }
  | {
      kind: "straight";
      radiusM: null;
      curvaturePerM: 0;
      direction: null;
      error: FitError;
    }
  | {
      kind: "unavailable";
      radiusM: null;
      curvaturePerM: null;
      direction: null;
      error: null;
      reason: UnavailableReason;
    };

export interface FittedCurvatureSample {
  coordinateIndex: number;
  coordinate: Coordinate;
  offsetM: number;
  windowStartM: number;
  windowEndM: number;
  pointCount: number;
  fit: CurvatureFitResult;
}

function unavailable(reason: UnavailableReason): CurvatureFitResult {
  return {
    kind: "unavailable",
    radiusM: null,
    curvaturePerM: null,
    direction: null,
    error: null,
    reason,
  };
}

function resolveOptions(
  overrides: Partial<CurvatureFitOptions>,
): CurvatureFitOptions {
  const options = {
    ...DEFAULT_CURVATURE_FIT_OPTIONS,
    ...overrides,
  };

  if (
    Object.values(options).some(
      (value) => !Number.isFinite(value) || value <= 0,
    ) ||
    !Number.isInteger(options.minPoints) ||
    options.minPoints < 4 ||
    options.minSideM > options.halfWindowM ||
    options.halfWindowM > 10_000 ||
    options.maxRmsErrorM > options.maxResidualM
  ) {
    throw new Error("Invalid curvature fit options.");
  }

  return options;
}

function pointDistance(
  a: LocalMeterCoordinate,
  b: LocalMeterCoordinate,
): number {
  return Math.hypot(b.xM - a.xM, b.yM - a.yM);
}

function fitPlanar(
  input: readonly LocalMeterCoordinate[],
  options: CurvatureFitOptions,
): CurvatureFitResult {
  const points: LocalMeterCoordinate[] = [];

  for (const point of input) {
    if (
      !Number.isFinite(point.xM) ||
      !Number.isFinite(point.yM)
    ) {
      throw new Error("Invalid local coordinate.");
    }

    const previous = points.at(-1);

    if (!previous || pointDistance(previous, point) >= 0.1) {
      points.push(point);
    }
  }

  if (points.length < options.minPoints) {
    return unavailable("insufficient-points");
  }

  const gaps = points.slice(1).map(
    (point, i) => pointDistance(points[i], point),
  );

  if (gaps.some((gap) => gap > options.maxGapM)) {
    return unavailable("sparse-points");
  }

  const first = points[0];
  const last = points.at(-1)!;
  const chordM = pointDistance(first, last);

  if (chordM < 0.1) {
    return unavailable("reversal");
  }

  // 折返しや半周を超える形状を一つの曲線として扱わない。
  const ux = (last.xM - first.xM) / chordM;
  const uy = (last.yM - first.yM) / chordM;
  let previousProgress = 0;

  for (const point of points) {
    const progress =
      (point.xM - first.xM) * ux +
      (point.yM - first.yM) * uy;

    if (progress < previousProgress - 0.1) {
      return unavailable("reversal");
    }

    previousProgress = Math.max(previousProgress, progress);
  }

  // 点が密集する場所に近似が偏らないよう距離で重み付けする。
  const weights = points.map(
    (_, i) => ((gaps[i - 1] ?? 0) + (gaps[i] ?? 0)) / 2,
  );

  const lineError = fitLineError(points, weights);

  if (lineError.maxM <= options.straightToleranceM) {
    return {
      kind: "straight",
      radiusM: null,
      curvaturePerM: 0,
      direction: null,
      error: lineError,
    };
  }

  const circle = fitRobustCircle(
    points,
    weights,
    options.noiseScaleM,
  );

  if (circle === null) {
    return unavailable("unstable-fit");
  }

  // 円として十分に説明できない形状は未確定にする。
  if (
    circle.error.rmsM > options.maxRmsErrorM ||
    circle.error.maxM > options.maxResidualM ||
    circle.error.rmsM > lineError.rmsM * 0.65
  ) {
    return unavailable("mixed-geometry");
  }

  let sweep = 0;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];

    const ax = a.xM - circle.xM;
    const ay = a.yM - circle.yM;
    const bx = b.xM - circle.xM;
    const by = b.yM - circle.yM;

    sweep += Math.atan2(
      ax * by - ay * bx,
      ax * bx + ay * by,
    );
  }

  if (
    Math.abs(sweep) < 1e-6 ||
    Math.abs(sweep) > Math.PI
  ) {
    return unavailable("unstable-fit");
  }

  const sign = Math.sign(sweep);

  return {
    kind: "curve",
    radiusM: circle.radiusM,
    curvaturePerM: sign / circle.radiusM,
    direction: sign > 0 ? "left" : "right",
    error: circle.error,
  };
}

/**
 * 順序付きの局所メートル座標列から曲線を近似する。
 */
export function fitPlanarCurvature(
  points: readonly LocalMeterCoordinate[],
  options: Partial<CurvatureFitOptions> = {},
): CurvatureFitResult {
  return fitPlanar(points, resolveOptions(options));
}

/**
 * 元の座標点を距離窓で抽出し、各点の曲率を近似する。
 * 補間点を追加せず、Segmentを跨がない。
 */
export function sampleFittedCurvature(
  geometry: RailwayGeometry,
  overrides: Partial<CurvatureFitOptions> = {},
): FittedCurvatureSample[] {
  const options = resolveOptions(overrides);
  const {
    coordinates,
    cumulativeDistancesM: offsets,
  } = geometry;

  const samples: FittedCurvatureSample[] = [];
  let first = 0;
  let last = 0;

  for (let i = 1; i < coordinates.length - 1; i++) {
    const offsetM = offsets[i];

    while (
      first < i &&
      offsets[first] < offsetM - options.halfWindowM
    ) {
      first++;
    }

    last = Math.max(last, i);

    while (
      last + 1 < coordinates.length &&
      offsets[last + 1] <= offsetM + options.halfWindowM
    ) {
      last++;
    }

    const sample = {
      coordinateIndex: i,
      coordinate: [...coordinates[i]] as Coordinate,
      offsetM,
      windowStartM: offsets[first],
      windowEndM: offsets[last],
      pointCount: last - first + 1,
    };

    let fit: CurvatureFitResult;

    if (sample.pointCount < options.minPoints) {
      fit = unavailable("insufficient-points");
    } else if (
      offsetM - sample.windowStartM < options.minSideM ||
      sample.windowEndM - offsetM < options.minSideM
    ) {
      fit = unavailable("insufficient-coverage");
    } else {
      const local: LocalMeterCoordinate[] = [];

      for (let j = first; j <= last; j++) {
        const point = projectToLocalMeters(
          coordinates[i],
          coordinates[j],
        );

        if (point === null) {
          break;
        }

        local.push(point);
      }

      fit = local.length === sample.pointCount
        ? fitPlanar(local, options)
        : unavailable("projection-range");
    }

    samples.push({ ...sample, fit });
  }

  return samples;
}