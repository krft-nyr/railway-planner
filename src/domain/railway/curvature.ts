import { assertCoordinate } from "./geometry.js";
import type { RailwayGeometry } from "./geometry.js";
import type { Coordinate } from "./types.js";

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MIN_BASELINE_M = 0.1;
const STRAIGHT_SIN_EPSILON = 1e-8;
const MAX_PROJECTION_DISTANCE_M = 10_000;

export interface LocalMeterCoordinate {
  xM: number;
  yM: number;
}

export type CurvatureResult =
  | {
      kind: "curve";
      radiusM: number;
      curvaturePerM: number;
      direction: "left" | "right";
      turnAngleDeg: number;
    }
  | {
      kind: "straight";
      radiusM: null;
      curvaturePerM: 0;
      direction: null;
      turnAngleDeg: 0;
    }
  | {
      kind: "unavailable";
      radiusM: null;
      curvaturePerM: null;
      direction: null;
      turnAngleDeg: null;
      reason: "short-baseline" | "reversal" | "projection-range";
    };

export interface CurvatureSample {
  coordinateIndex: number;
  coordinate: Coordinate;
  offsetM: number;
  curvature: CurvatureResult;
}

function unavailable(
  reason: Extract<CurvatureResult, { kind: "unavailable" }>["reason"],
): CurvatureResult {
  return {
    kind: "unavailable",
    radiusM: null,
    curvaturePerM: null,
    direction: null,
    turnAngleDeg: null,
    reason,
  };
}

/**
 * 緯度経度を原点中心の局所メートル座標へ変換する。
 * xは東、yは北。球面の正距方位図法を使用する。
 */
export function projectToLocalMeters(
  origin: Coordinate,
  coordinate: Coordinate,
): LocalMeterCoordinate | null {
  assertCoordinate(origin);
  assertCoordinate(coordinate);

  const latitude0 = origin[1] * DEG_TO_RAD;
  const latitude = coordinate[1] * DEG_TO_RAD;
  const deltaLongitude =
    (coordinate[0] - origin[0]) * DEG_TO_RAD;

  const east =
    Math.cos(latitude) * Math.sin(deltaLongitude);

  const north =
    Math.cos(latitude0) * Math.sin(latitude) -
    Math.sin(latitude0) *
    Math.cos(latitude) *
    Math.cos(deltaLongitude);

  const dot =
    Math.sin(latitude0) * Math.sin(latitude) +
    Math.cos(latitude0) *
    Math.cos(latitude) *
    Math.cos(deltaLongitude);

  const sinDistance = Math.hypot(east, north);
  const angularDistance = Math.atan2(sinDistance, dot);
  const distanceM = EARTH_RADIUS_M * angularDistance;

  if (distanceM > MAX_PROJECTION_DISTANCE_M) {
    return null;
  }

  if (sinDistance === 0) {
    return { xM: 0, yM: 0 };
  }

  const scale = distanceM / sinDistance;

  return {
    xM: east * scale,
    yM: north * scale,
  };
}

/**
 * 平面上の3点から符号付き曲率を算出する。
 * 正の曲率は左曲線、負の曲率は右曲線を表す。
 */
export function calculatePlanarCurvature(
  a: LocalMeterCoordinate,
  b: LocalMeterCoordinate,
  c: LocalMeterCoordinate,
): CurvatureResult {
  for (const point of [a, b, c]) {
    if (
      !Number.isFinite(point.xM) ||
      !Number.isFinite(point.yM)
    ) {
      throw new Error("Invalid local coordinate.");
    }
  }

  const abX = b.xM - a.xM;
  const abY = b.yM - a.yM;
  const bcX = c.xM - b.xM;
  const bcY = c.yM - b.yM;

  const lengthAB = Math.hypot(abX, abY);
  const lengthBC = Math.hypot(bcX, bcY);
  const lengthAC = Math.hypot(
    c.xM - a.xM,
    c.yM - a.yM,
  );

  if (
    !Number.isFinite(lengthAB) ||
    !Number.isFinite(lengthBC) ||
    !Number.isFinite(lengthAC)
  ) {
    throw new Error("Invalid local baseline.");
  }

  if (
    lengthAB < MIN_BASELINE_M ||
    lengthBC < MIN_BASELINE_M ||
    lengthAC < MIN_BASELINE_M
  ) {
    return unavailable("short-baseline");
  }

  const ux = abX / lengthAB;
  const uy = abY / lengthAB;
  const vx = bcX / lengthBC;
  const vy = bcY / lengthBC;

  const sinTurn = ux * vy - uy * vx;
  const cosTurn = ux * vx + uy * vy;

  if (Math.abs(sinTurn) <= STRAIGHT_SIN_EPSILON) {
    if (cosTurn < 0) {
      return unavailable("reversal");
    }

    return {
      kind: "straight",
      radiusM: null,
      curvaturePerM: 0,
      direction: null,
      turnAngleDeg: 0,
    };
  }

  const curvaturePerM = 2 * sinTurn / lengthAC;

  return {
    kind: "curve",
    radiusM: 1 / Math.abs(curvaturePerM),
    curvaturePerM,
    direction: curvaturePerM > 0 ? "left" : "right",
    turnAngleDeg: Math.atan2(sinTurn, cosTurn) * RAD_TO_DEG,
  };
}

/**
 * 線路上の3つの緯度経度から中央点の曲率を推定する。
 */
export function calculateCurvature(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate,
): CurvatureResult {
  const localA = projectToLocalMeters(b, a);
  const localC = projectToLocalMeters(b, c);

  if (localA === null || localC === null) {
    return unavailable("projection-range");
  }

  return calculatePlanarCurvature(
    localA,
    { xM: 0, yM: 0 },
    localC,
  );
}

/**
 * 既存の線形に含まれる各内部座標点の曲率を取得する。
 * 補間や平滑化は行わない。
 */
export function sampleGeometryCurvature(
  geometry: RailwayGeometry,
): CurvatureSample[] {
  const samples: CurvatureSample[] = [];
  const { coordinates, cumulativeDistancesM } = geometry;

  for (let i = 1; i < coordinates.length - 1; i++) {
    samples.push({
      coordinateIndex: i,
      coordinate: [...coordinates[i]],
      offsetM: cumulativeDistancesM[i],
      curvature: calculateCurvature(
        coordinates[i - 1],
        coordinates[i],
        coordinates[i + 1],
      ),
    });
  }

  return samples;
}