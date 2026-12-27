import {
  normalizeAnchor,
} from "./anchor.js";

import type {
  RailwayNetworkIndex,
} from "./network.js";

import type {
  RailwayAnchor,
  RailwayStation,
  RailwayTraversal,
  RailwayRouteResult,
  RailwayRouteStation,
  StationId,
} from "./types.js";


interface IndexedStation {
  station: RailwayStation;

  anchor: RailwayAnchor;
}


interface StationOccurrence {
  station: RailwayStation;

  cumulativeDistanceM: number;
}


/**
 * 2つの正規化済みAnchorが
 * 同一地点を表しているか判定する。
 */
function anchorsEqual(
  a: RailwayAnchor,
  b: RailwayAnchor,
): boolean {
  if (
    a.type === "node" &&
    b.type === "node"
  ) {
    return a.nodeId === b.nodeId;
  }

  if (
    a.type === "segment" &&
    b.type === "segment"
  ) {
    return (
      a.segmentId === b.segmentId &&
      a.offsetM === b.offsetM
    );
  }

  return false;
}


/**
 * 通過対象のSegment上における
 * Anchorの位置を取得する。
 *
 * 対象Segmentに属さない場合はnull。
 */
function getAnchorOffset(
  index: RailwayNetworkIndex,

  traversal: RailwayTraversal,

  anchor: RailwayAnchor,
): number | null {
  if (anchor.type === "segment") {
    return anchor.segmentId === traversal.segmentId
      ? anchor.offsetM
      : null;
  }

  const indexed = index.segments.get(
    traversal.segmentId,
  )!;

  const {
    segment,
    geometry,
  } = indexed;

  if (anchor.nodeId === segment.startNodeId) {
    return 0;
  }

  if (anchor.nodeId === segment.endNodeId) {
    return geometry.lengthM;
  }

  return null;
}


/**
 * 1つのTraversalを通過する際の
 * 通過駅を抽出する。
 */
function collectTraversalStations(
  index: RailwayNetworkIndex,

  stations: readonly IndexedStation[],

  traversal: RailwayTraversal,

  cumulativeDistanceM: number,
): StationOccurrence[] {
  const minOffsetM = Math.min(
    traversal.fromOffsetM,
    traversal.toOffsetM,
  );

  const maxOffsetM = Math.max(
    traversal.fromOffsetM,
    traversal.toOffsetM,
  );

  const result: StationOccurrence[] = [];

  for (const {
    station,
    anchor,
  } of stations) {
    const offsetM = getAnchorOffset(
      index,
      traversal,
      anchor,
    );

    if (offsetM === null) {
      continue;
    }

    // 実際に通過する区間外の駅は除外する。

    if (
      offsetM < minOffsetM ||
      offsetM > maxOffsetM
    ) {
      continue;
    }

    // 逆方向の通過にも対応する。

    const distanceM = Math.abs(
      offsetM - traversal.fromOffsetM,
    );

    result.push({
      station,

      cumulativeDistanceM:
        cumulativeDistanceM + distanceM,
    });
  }

  return result;
}


/**
 * 経路探索結果から、
 * 経路上の全駅を通過順に抽出する。
 */
export function collectRouteStations(
  index: RailwayNetworkIndex,

  stations: readonly RailwayStation[],

  route: RailwayRouteResult,
): RailwayRouteStation[] {
  const indexedStations =
    stations.map<IndexedStation>((station) => ({
      station,

      anchor: normalizeAnchor(
        index,
        station.anchor,
      ),
    }));

  const occurrences: StationOccurrence[] = [];

  let cumulativeDistanceM = 0;

  // 実際の通過区間を順番に走査する。

  for (const traversal of route.traversals) {
    occurrences.push(
      ...collectTraversalStations(
        index,
        indexedStations,
        traversal,
        cumulativeDistanceM,
      ),
    );

    cumulativeDistanceM += traversal.distanceM;
  }

  // 起点と終点が同一地点の場合。

  if (route.traversals.length === 0) {
    const firstLeg = route.legs[0];

    if (firstLeg) {
      const anchor = normalizeAnchor(
        index,
        firstLeg.from,
      );

      for (const entry of indexedStations) {
        if (anchorsEqual(entry.anchor, anchor)) {
          occurrences.push({
            station: entry.station,
            cumulativeDistanceM: 0,
          });
        }
      }
    }
  }

  // 累積距離順に並べる。

  occurrences.sort(
    (a, b) =>
      a.cumulativeDistanceM -
        b.cumulativeDistanceM ||

      a.station.id.localeCompare(
        b.station.id,
      ),
  );

  const result: RailwayRouteStation[] = [];

  const lastOccurrences = new Map<
    StationId,
    number
  >();

  for (const occurrence of occurrences) {
    const {
      station,
      cumulativeDistanceM,
    } = occurrence;

    // Segmentの境界や経由駅で発生する
    // 同一通過の重複を除去する。
    //
    // 離れた累積距離で再び同じ駅を
    // 通過した場合は除去しない。

    if (
      lastOccurrences.get(station.id) ===
        cumulativeDistanceM
    ) {
      continue;
    }

    const previous = result.at(-1);

    result.push({
      station,

      cumulativeDistanceM,

      distanceFromPreviousM: previous
        ? cumulativeDistanceM -
          previous.cumulativeDistanceM
        : null,
    });

    lastOccurrences.set(
      station.id,
      cumulativeDistanceM,
    );
  }

  return result;
}