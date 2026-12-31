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

const STATION_DISTANCE_EPSILON_M = 0.000001;

interface StationVisit {
  occurrence: StationOccurrence;
  markerIds: Set<StationId>;
  priority: number;
}

function sameDistance(a: number, b: number): boolean {
  return Math.abs(a - b) <= STATION_DISTANCE_EPSILON_M;
}

/**
 * 同じ駅の連続したマーカーを1回の通過として扱う。
 */
function collapseStationOccurrences(
  occurrences: readonly StationOccurrence[],
  route: RailwayRouteResult,
  waypointStationIds: readonly StationId[],
): StationOccurrence[] {
  const waypointDistances = [0];

  for (const leg of route.legs) {
    waypointDistances.push(
      waypointDistances[waypointDistances.length - 1]! +
      leg.distanceM,
    );
  }

  function getPriority(occurrence: StationOccurrence): number {
    let priority =
      sameDistance(occurrence.cumulativeDistanceM, 0) ||
      sameDistance(occurrence.cumulativeDistanceM, route.distanceM)
        ? 1
        : 0;

    for (let i = 0; i < waypointStationIds.length; i++) {
      if (
        waypointStationIds[i] !== occurrence.station.id ||
        !sameDistance(
          waypointDistances[i]!,
          occurrence.cumulativeDistanceM,
        )
      ) {
        continue;
      }

      const isEndpoint =
        i === 0 || i === waypointStationIds.length - 1;

      priority = Math.max(priority, isEndpoint ? 3 : 2);
    }

    return priority;
  }

  function mergeVisit(
    target: StationVisit,
    source: StationVisit,
  ): void {
    for (const id of source.markerIds) {
      target.markerIds.add(id);
    }

    if (
      source.priority > target.priority ||
      (
        source.priority === target.priority &&
        source.occurrence.station.id.localeCompare(
          target.occurrence.station.id,
        ) < 0
      )
    ) {
      target.occurrence = source.occurrence;
      target.priority = source.priority;
    }
  }

  // 同一地点で発生する重複を除去する。
  const distinct: StationVisit[] = [];
  const lastByIdentity = new Map<string, StationVisit>();

  for (const occurrence of occurrences) {
    const { station, cumulativeDistanceM } = occurrence;
    const identity = station.groupId === undefined
      ? `station:${station.id}`
      : `group:${station.groupId}`;

    const visit: StationVisit = {
      occurrence,
      markerIds: new Set([station.id]),
      priority: getPriority(occurrence),
    };

    const previous = lastByIdentity.get(identity);

    if (
      previous &&
      sameDistance(
        previous.occurrence.cumulativeDistanceM,
        cumulativeDistanceM,
      )
    ) {
      mergeVisit(previous, visit);
      continue;
    }

    distinct.push(visit);
    lastByIdentity.set(identity, visit);
  }

  // 異なる位置にある連続した統合駅マーカーをまとめる。
  const visits: StationVisit[] = [];

  for (const visit of distinct) {
    const previous = visits.at(-1);
    const groupId = visit.occurrence.station.groupId;

    if (
      previous &&
      groupId !== undefined &&
      groupId === previous.occurrence.station.groupId &&
      ![...visit.markerIds].some(
        (id) => previous.markerIds.has(id),
      ) &&
      !(previous.priority > 0 && visit.priority > 0)
    ) {
      mergeVisit(previous, visit);
      continue;
    }

    visits.push(visit);
  }

  return visits.map((visit) => visit.occurrence);
}

/**
 * 経路探索結果から経路上の全駅を通過順に抽出する。
 */
export function collectRouteStations(
  index: RailwayNetworkIndex,
  stations: readonly RailwayStation[],
  route: RailwayRouteResult,
  waypointStationIds: readonly StationId[] = [],
): RailwayRouteStation[] {
  const indexedStations =
    stations.map<IndexedStation>((station) => ({
      station,
      anchor: normalizeAnchor(index, station.anchor),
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
      const anchor = normalizeAnchor(index, firstLeg.from);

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
      a.cumulativeDistanceM - b.cumulativeDistanceM ||
      a.station.id.localeCompare(b.station.id),
  );

  // 統合駅を考慮して重複した通過を整理する。
  const visits = collapseStationOccurrences(
    occurrences,
    route,
    waypointStationIds,
  );

  // 整理後の駅一覧から駅間距離を再計算する。
  return visits.map((occurrence, index) => ({
    station: occurrence.station,
    cumulativeDistanceM: occurrence.cumulativeDistanceM,
    distanceFromPreviousM: index === 0
      ? null
      : occurrence.cumulativeDistanceM -
        visits[index - 1]!.cumulativeDistanceM,
  }));
}