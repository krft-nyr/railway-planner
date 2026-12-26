import {
  along,
  distance,
  lineString,
  nearestPointOnLine,
} from "@turf/turf";

import type { Coordinate } from "./types.js";

export interface RailwayGeometry {
  coordinates: Coordinate[];
  cumulativeDistancesM: number[];
  lengthM: number;
}

export interface GeometrySnapResult {
  coordinate: Coordinate;
  offsetM: number;
  distanceM: number;
}

export function assertCoordinate(
  coordinate: Coordinate,
): void {
  const [lng, lat] = coordinate;

  if (
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    lng < -180 ||
    lng > 180 ||
    lat < -90 ||
    lat > 90
  ) {
    throw new Error(
      `Invalid coordinate: ${coordinate}`,
    );
  }
}

export function coordinatesEqual(
  a: Coordinate,
  b: Coordinate,
): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/**
 * 線形と累積距離を構築する。
 */
export function createGeometry(
  coordinates: readonly Coordinate[],
): RailwayGeometry {
  const cleaned: Coordinate[] = [];

  for (const coordinate of coordinates) {
    assertCoordinate(coordinate);

    const previous = cleaned.at(-1);

    if (
      !previous ||
      !coordinatesEqual(previous, coordinate)
    ) {
      cleaned.push([
        coordinate[0],
        coordinate[1],
      ]);
    }
  }

  if (cleaned.length < 2) {
    throw new Error(
      "Geometry requires at least two coordinates.",
    );
  }

  const cumulativeDistancesM = [0];

  let lengthM = 0;

  for (let i = 1; i < cleaned.length; i++) {
    lengthM += distance(
      cleaned[i - 1],
      cleaned[i],
      { units: "meters" },
    );

    cumulativeDistancesM.push(lengthM);
  }

  if (lengthM <= 0) {
    throw new Error("Geometry has no length.");
  }

  return {
    coordinates: cleaned,
    cumulativeDistancesM,
    lengthM,
  };
}

export function assertOffset(
  geometry: RailwayGeometry,
  offsetM: number,
): void {
  if (
    !Number.isFinite(offsetM) ||
    offsetM < 0 ||
    offsetM > geometry.lengthM
  ) {
    throw new Error(
      `Invalid geometry offset: ${offsetM}`,
    );
  }
}

/**
 * 線形上の指定距離地点の座標を取得する。
 */
export function coordinateAt(
  geometry: RailwayGeometry,
  offsetM: number,
): Coordinate {
  assertOffset(geometry, offsetM);

  if (offsetM === 0) {
    return [...geometry.coordinates[0]];
  }

  if (offsetM === geometry.lengthM) {
    return [...geometry.coordinates.at(-1)!];
  }

  const result = along(
    lineString(geometry.coordinates),
    offsetM,
    { units: "meters" },
  );

  const [lng, lat] = result.geometry.coordinates;

  return [lng, lat];
}

/**
 * 線形の一部分を取得する。
 * 逆方向にも対応。
 */
export function sliceGeometry(
  geometry: RailwayGeometry,
  fromM: number,
  toM: number,
): Coordinate[] {
  assertOffset(geometry, fromM);
  assertOffset(geometry, toM);

  if (fromM === toM) {
    return [coordinateAt(geometry, fromM)];
  }

  const reversed = fromM > toM;

  const startM = Math.min(fromM, toM);
  const endM = Math.max(fromM, toM);

  const result: Coordinate[] = [
    coordinateAt(geometry, startM),
  ];

  for (
    let i = 1;
    i < geometry.coordinates.length - 1;
    i++
  ) {
    const offsetM =
      geometry.cumulativeDistancesM[i];

    if (offsetM > startM && offsetM < endM) {
      result.push([...geometry.coordinates[i]]);
    }
  }

  result.push(coordinateAt(geometry, endM));

  return reversed ? result.reverse() : result;
}

/**
 * 任意の座標を線形上にスナップする。
 */
export function snapToGeometry(
  geometry: RailwayGeometry,
  coordinate: Coordinate,
): GeometrySnapResult {
  assertCoordinate(coordinate);

  const result = nearestPointOnLine(
    lineString(geometry.coordinates),
    coordinate,
    { units: "meters" },
  );

  const [lng, lat] = result.geometry.coordinates;

  const offsetM = result.properties.location;

  if (
    typeof offsetM !== "number" ||
    !Number.isFinite(offsetM)
  ) {
    throw new Error("Unable to calculate offset.");
  }

  const snapped: Coordinate = [lng, lat];

  return {
    coordinate: snapped,

    offsetM: Math.max(
      0,
      Math.min(geometry.lengthM, offsetM),
    ),

    distanceM: distance(
      coordinate,
      snapped,
      { units: "meters" },
    ),
  };
}