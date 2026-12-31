import { findStationRoute } from "./routing.js";
import { getStationGroupMembers } from "./editing/stationGroups.js";
import type { RailwayNetworkIndex } from "./network.js";
import type {
  RailwayStation,
  RailwayRouteResult,
  StationId,
} from "./types.js";

/**
 * ユーザーが編集中の経路。
 */
export interface RailwayRouteSelection {
  startStationId: StationId | null;
  viaStationIds: StationId[];
  endStationId: StationId | null;
}

/**
 * 経路設定の解決結果。
 */
export type RailwayRouteResolution =
  | {
      status: "incomplete";
    }
  | {
      status: "invalid";
      missingStationIds: StationId[];
    }
  | {
      status: "unreachable";
    }
  | {
      status: "ready";
      resolvedStartStationId: StationId;
      resolvedEndStationId: StationId;
      result: RailwayRouteResult;
    };

/**
 * 空の経路設定を生成する。
 */
export function createEmptyRouteSelection(): RailwayRouteSelection {
  return {
    startStationId: null,
    viaStationIds: [],
    endStationId: null,
  };
}

/**
 * ユーザーが指定した駅から経路を探索する。
 *
 * 起点・終点は駅グループ内から最適なマーカーを選択する。
 * 経由駅は明示的に指定されたマーカーを使用する。
 */
export function resolveRouteSelection(
  index: RailwayNetworkIndex,
  stations: readonly RailwayStation[],
  selection: RailwayRouteSelection,
): RailwayRouteResolution {
  if (
    selection.startStationId === null ||
    selection.endStationId === null
  ) {
    return {
      status: "incomplete",
    };
  }

  const stationIds = [
    selection.startStationId,
    ...selection.viaStationIds,
    selection.endStationId,
  ];

  const stationIndex = new Map(
    stations.map((station) => [station.id, station] as const),
  );

  const missingStationIds = stationIds.filter(
    (id) => !stationIndex.has(id),
  );

  if (missingStationIds.length > 0) {
    return {
      status: "invalid",
      missingStationIds: [...new Set(missingStationIds)],
    };
  }

  // 起点候補を駅グループから取得する。
  const startCandidates = getStationGroupMembers(
    stations,
    selection.startStationId,
  ).sort((a, b) => a.id.localeCompare(b.id));

  // 終点候補を駅グループから取得する。
  const endCandidates = getStationGroupMembers(
    stations,
    selection.endStationId,
  ).sort((a, b) => a.id.localeCompare(b.id));

  // 経由駅はグループ展開せず、指定マーカーに固定する。
  const viaStations = selection.viaStationIds.map(
    (id) => stationIndex.get(id)!,
  );

  let best: Extract<
    RailwayRouteResolution,
    { status: "ready" }
  > | null = null;

  for (const startStation of startCandidates) {
    for (const endStation of endCandidates) {
      const waypoints = [
        startStation,
        ...viaStations,
        endStation,
      ];

      const result = findStationRoute(index, waypoints);

      if (result === null) {
        continue;
      }

      if (
        best === null ||
        result.distanceM < best.result.distanceM
      ) {
        best = {
          status: "ready",
          resolvedStartStationId: startStation.id,
          resolvedEndStationId: endStation.id,
          result,
        };
      }
    }
  }

  return best ?? {
    status: "unreachable",
  };
}