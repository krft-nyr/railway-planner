import {
  anchorOffsetOnLine,
} from "./anchor.js";

import type {
  RailwayNetworkIndex,
} from "./network.js";

import type {
  LineId,
  StationId,
  RailwayStation,
  RailwayLineStation,
  AdjacentStation,
  StationAdjacency,
} from "./types.js";

/**
 * 路線上の駅を起点から順に取得する。
 */
export function getLineStations(
  index: RailwayNetworkIndex,
  lineId: LineId,
  stations: readonly RailwayStation[],
): RailwayLineStation[] {
  const line = index.lines.get(lineId);

  if (!line) {
    throw new Error(`Unknown line: ${lineId}`);
  }

  const result: RailwayLineStation[] = [];

  for (const station of stations) {
    const offsetM = anchorOffsetOnLine(
      index,
      line,
      station.anchor,
    );

    if (offsetM === null) {
      continue;
    }

    result.push({
      station,
      lineId,
      offsetM,
    });
  }

  return result.sort(
    (a, b) =>
      a.offsetM - b.offsetM ||
      a.station.id.localeCompare(b.station.id),
  );
}

/**
 * 同一区間を共有する路線の重複表示を防ぐ。
 */
function adjacencyKey(
  previous: AdjacentStation | null,
  next: AdjacentStation | null,
): string {
  const neighbors = [previous, next]
    .filter(
      (entry): entry is AdjacentStation =>
        entry !== null,
    )
    .map((entry) =>
      JSON.stringify([
        entry.station.id,
        Math.round(entry.distanceM * 1000),
      ]),
    )
    .sort();

  return JSON.stringify(neighbors);
}

/**
 * 選択中の駅の隣接駅を取得する。
 */
export function getStationAdjacencies(
  index: RailwayNetworkIndex,
  stationId: StationId,
  stations: readonly RailwayStation[],
): StationAdjacency[] {
  const ids = new Set<StationId>();

  for (const station of stations) {
    if (ids.has(station.id)) {
      throw new Error(
        `Duplicate station: ${station.id}`,
      );
    }

    ids.add(station.id);
  }

  const target = stations.find(
    (station) => station.id === stationId,
  );

  if (!target) {
    return [];
  }

  const pages = new Map<
    string,
    StationAdjacency
  >();

  for (const lineId of index.lines.keys()) {
    const lineStations = getLineStations(
      index,
      lineId,
      stations,
    );

    const position = lineStations.findIndex(
      (entry) => entry.station.id === stationId,
    );

    if (position === -1) {
      continue;
    }

    const current = lineStations[position];

    const previousEntry =
      lineStations[position - 1];

    const nextEntry =
      lineStations[position + 1];

    const previous: AdjacentStation | null =
      previousEntry
        ? {
            station: previousEntry.station,
            distanceM:
              current.offsetM -
              previousEntry.offsetM,
          }
        : null;

    const next: AdjacentStation | null =
      nextEntry
        ? {
            station: nextEntry.station,
            distanceM:
              nextEntry.offsetM -
              current.offsetM,
          }
        : null;

    if (!previous && !next) {
      continue;
    }

    const key = adjacencyKey(previous, next);

    const existing = pages.get(key);

    if (existing) {
      existing.lineIds.push(lineId);
      continue;
    }

    pages.set(key, {
      lineIds: [lineId],
      station: target,
      previous,
      next,
    });
  }

  return [...pages.values()];
}