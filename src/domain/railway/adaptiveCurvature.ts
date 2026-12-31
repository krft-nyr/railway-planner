import { sampleFittedCurvature } from "./curvatureFit.js";
import type {
  CurvatureFitOptions,
  CurvatureFitResult,
  FittedCurvatureSample,
} from "./curvatureFit.js";
import type { RailwayGeometry } from "./geometry.js";

export const DEFAULT_CURVATURE_WINDOWS_M = [
  60, 100, 150, 200, 300, 400,
] as const;

export interface AdaptiveCurvatureOptions {
  halfWindowsM?: readonly number[];
  fitOptions?: Omit<Partial<CurvatureFitOptions>, "halfWindowM">;
  radiusRatioLimit?: number;
}

export type WindowAgreement =
  | "none"
  | "single"
  | "consistent"
  | "conflicting";

export interface AdaptiveCurvatureAttempt {
  halfWindowM: number;
  windowStartM: number;
  windowEndM: number;
  pointCount: number;
  fit: CurvatureFitResult;
}

export interface AdaptiveCurvatureSample
  extends FittedCurvatureSample {
  halfWindowM: number;
  validWindowCount: number;
  agreement: WindowAgreement;
  attempts: AdaptiveCurvatureAttempt[];
}

function fitsAgree(
  a: CurvatureFitResult,
  b: CurvatureFitResult,
  radiusRatioLimit: number,
): boolean {
  if (
    a.kind === "unavailable" ||
    b.kind === "unavailable"
  ) {
    return false;
  }

  if (a.kind === "straight" || b.kind === "straight") {
    return a.kind === b.kind;
  }

  return (
    a.direction === b.direction &&
    Math.max(a.radiusM, b.radiusM) /
      Math.min(a.radiusM, b.radiusM) <= radiusRatioLimit
  );
}

/**
 * 同じ座標点を使った窓は1候補として数える。
 */
function collectAttempts(
  passes: readonly {
    halfWindowM: number;
    samples: readonly FittedCurvatureSample[];
  }[],
  index: number,
): AdaptiveCurvatureAttempt[] {
  const attempts: AdaptiveCurvatureAttempt[] = [];
  const seen = new Set<string>();

  for (const pass of passes) {
    const sample = pass.samples[index];

    const key =
      `${sample.windowStartM}:${sample.windowEndM}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    attempts.push({
      halfWindowM: pass.halfWindowM,
      windowStartM: sample.windowStartM,
      windowEndM: sample.windowEndM,
      pointCount: sample.pointCount,
      fit: sample.fit,
    });
  }

  return attempts;
}

/**
 * 各解析窓を比較し、局所的な曲率と候補間の一致度を取得する。
 */
export function sampleAdaptiveCurvature(
  geometry: RailwayGeometry,
  options: AdaptiveCurvatureOptions = {},
): AdaptiveCurvatureSample[] {
  const windows = [...new Set(
    options.halfWindowsM ?? DEFAULT_CURVATURE_WINDOWS_M,
  )].sort((a, b) => a - b);

  const radiusRatioLimit = options.radiusRatioLimit ?? 1.25;

  if (
    windows.length === 0 ||
    windows.some(
      (window) =>
        !Number.isFinite(window) ||
        window <= 0 ||
        window > 10_000,
    ) ||
    !Number.isFinite(radiusRatioLimit) ||
    radiusRatioLimit < 1
  ) {
    throw new Error("Invalid adaptive curvature options.");
  }

  const passes = windows.map((halfWindowM) => ({
    halfWindowM,
    samples: sampleFittedCurvature(geometry, {
      ...options.fitOptions,
      halfWindowM,
    }),
  }));

  return passes[0].samples.map((base, index) => {
    const attempts = collectAttempts(passes, index);

    const valid = attempts.filter(
      (attempt) => attempt.fit.kind !== "unavailable",
    );

    // 曲線は局所的なもの、直線は広い範囲の裏付けを優先する。
    const selected =
      valid.find((attempt) => attempt.fit.kind === "curve") ??
      valid.at(-1) ??
      attempts.at(-1)!;

    let agreement: WindowAgreement = "none";

    if (valid.length > 0) {
      const hasConflict = valid.some(
        (attempt) => !fitsAgree(
          selected.fit,
          attempt.fit,
          radiusRatioLimit,
        ),
      );

      const hasLocalReversal = attempts.some(
        (attempt) =>
          attempt.halfWindowM < selected.halfWindowM &&
          attempt.fit.kind === "unavailable" &&
          attempt.fit.reason === "reversal",
      );

      agreement = hasConflict || hasLocalReversal
        ? "conflicting"
        : valid.length === 1
          ? "single"
          : "consistent";
    }

    return {
      coordinateIndex: base.coordinateIndex,
      coordinate: base.coordinate,
      offsetM: base.offsetM,
      windowStartM: selected.windowStartM,
      windowEndM: selected.windowEndM,
      pointCount: selected.pointCount,
      fit: selected.fit,
      halfWindowM: selected.halfWindowM,
      validWindowCount: valid.length,
      agreement,
      attempts,
    };
  });
}