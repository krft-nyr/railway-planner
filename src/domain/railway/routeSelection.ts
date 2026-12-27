import {
  findStationRoute,
} from "./routing.js";

import type {
  RailwayNetworkIndex,
} from "./network.js";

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

      result: RailwayRouteResult;
    };


/**
 * 空の経路設定を生成する。
 */
export function createEmptyRouteSelection():
  RailwayRouteSelection {

  return {
    startStationId: null,
    viaStationIds: [],
    endStationId: null,
  };
}


/**
 * ユーザーが指定した駅から経路を探索する。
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
    stations.map((station) => [
      station.id,
      station,
    ] as const),
  );

  const missingStationIds = stationIds.filter(
    (id) => !stationIndex.has(id),
  );

  if (missingStationIds.length > 0) {
    return {
      status: "invalid",

      missingStationIds: [
        ...new Set(missingStationIds),
      ],
    };
  }

  const waypoints = stationIds.map(
    (id) => stationIndex.get(id)!,
  );

  const result = findStationRoute(
    index,
    waypoints,
  );

  if (result === null) {
    return {
      status: "unreachable",
    };
  }

  return {
    status: "ready",
    result,
  };
}