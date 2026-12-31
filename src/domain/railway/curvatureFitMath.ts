import type { LocalMeterCoordinate } from "./curvature.js";

export interface FitError {
  rmsM: number;
  maxM: number;
}

interface Circle {
  xM: number;
  yM: number;
  radiusM: number;
}

function weightedMean(
  points: readonly LocalMeterCoordinate[],
  weights: readonly number[],
): LocalMeterCoordinate {
  const total = weights.reduce((sum, weight) => sum + weight, 0);

  return {
    xM: points.reduce(
      (sum, point, i) => sum + point.xM * weights[i],
      0,
    ) / total,
    yM: points.reduce(
      (sum, point, i) => sum + point.yM * weights[i],
      0,
    ) / total,
  };
}

function errorMetrics(
  residuals: readonly number[],
  weights: readonly number[],
): FitError {
  const total = weights.reduce((sum, weight) => sum + weight, 0);

  const sumSquares = residuals.reduce(
    (sum, residual, i) => sum + weights[i] * residual ** 2,
    0,
  );

  return {
    rmsM: Math.sqrt(sumSquares / total),
    maxM: residuals.reduce(
      (max, value) => Math.max(max, Math.abs(value)),
      0,
    ),
  };
}

/**
 * 距離に応じた重みを使った直線の直交最小二乗近似。
 */
export function fitLineError(
  points: readonly LocalMeterCoordinate[],
  weights: readonly number[],
): FitError {
  const mean = weightedMean(points, weights);
  let xx = 0;
  let xy = 0;
  let yy = 0;

  for (let i = 0; i < points.length; i++) {
    const x = points[i].xM - mean.xM;
    const y = points[i].yM - mean.yM;

    xx += weights[i] * x * x;
    xy += weights[i] * x * y;
    yy += weights[i] * y * y;
  }

  const angle = Math.atan2(2 * xy, xx - yy) / 2;

  const residuals = points.map((point) =>
    -(point.xM - mean.xM) * Math.sin(angle) +
    (point.yM - mean.yM) * Math.cos(angle),
  );

  return errorMetrics(residuals, weights);
}

/**
 * 重み付き代数的円近似。
 * 中心化して2元連立方程式を解く。
 */
function fitCircleOnce(
  points: readonly LocalMeterCoordinate[],
  weights: readonly number[],
): Circle | null {
  const mean = weightedMean(points, weights);
  const total = weights.reduce((sum, weight) => sum + weight, 0);

  let xx = 0;
  let xy = 0;
  let yy = 0;
  let xq = 0;
  let yq = 0;
  let qSum = 0;

  for (let i = 0; i < points.length; i++) {
    const x = points[i].xM - mean.xM;
    const y = points[i].yM - mean.yM;
    const q = x * x + y * y;
    const w = weights[i];

    xx += w * x * x;
    xy += w * x * y;
    yy += w * y * y;
    xq += w * x * q;
    yq += w * y * q;
    qSum += w * q;
  }

  const determinant = xx * yy - xy * xy;

  if (determinant <= 1e-12 * (xx + yy) ** 2) {
    return null;
  }

  const cx = (xq * yy - yq * xy) / (2 * determinant);
  const cy = (yq * xx - xq * xy) / (2 * determinant);

  const radiusM = Math.sqrt(
    cx * cx + cy * cy + qSum / total,
  );

  if (!Number.isFinite(radiusM) || radiusM <= 0) {
    return null;
  }

  return {
    xM: mean.xM + cx,
    yM: mean.yM + cy,
    radiusM,
  };
}

function radialResidual(
  point: LocalMeterCoordinate,
  circle: Circle,
): number {
  return Math.hypot(
    point.xM - circle.xM,
    point.yM - circle.yM,
  ) - circle.radiusM;
}

/**
 * 大きな残差の重みを下げて円を再近似する。
 * 誤差評価には元の重みを使い、外れ点も含める。
 */
export function fitRobustCircle(
  points: readonly LocalMeterCoordinate[],
  baseWeights: readonly number[],
  noiseScaleM: number,
): (Circle & { error: FitError }) | null {
  const initial = fitCircleOnce(points, baseWeights);

  if (initial === null) {
    return null;
  }

  let circle: Circle = initial;

  for (let iteration = 0; iteration < 4; iteration++) {
    const current = circle;

    const weights = points.map((point, i) => {
      const residual = Math.abs(radialResidual(point, current));

      return baseWeights[i] * Math.min(
        1,
        noiseScaleM / Math.max(residual, 1e-12),
      );
    });

    const next = fitCircleOnce(points, weights);

    if (next === null) {
      break;
    }

    circle = next;
  }

  return {
    ...circle,
    error: errorMetrics(
      points.map((point) => radialResidual(point, circle)),
      baseWeights,
    ),
  };
}