import { expandStationSelection } from "../src/domain/railway/editing/stationGroups.js";
import type { RailwayStation, StationId } from "../src/domain/railway/types.js";
import { countStationIdentities } from "./stationSelection.js";

export interface StationMergeRequest {
  stationIds: StationId[];
  primaryId: StationId;
  names: string[];
}

/**
 * 選択中の駅から統合リクエストを生成する。
 */
export function createStationMergeRequest(
  stations: readonly RailwayStation[],
  stationIds: readonly StationId[],
  primaryId: StationId | null,
): StationMergeRequest | null {
  const selected = expandStationSelection(stations, stationIds);

  if (
    primaryId === null ||
    !selected.some((station) => station.id === primaryId) ||
    countStationIdentities(selected) < 2 ||
    selected.some((station) => station.placement === "draft")
  ) {
    return null;
  }

  return {
    stationIds: selected.map((station) => station.id),
    primaryId,
    names: [...new Set(selected.map((station) => station.name))],
  };
}