import { getStationGroupMembers } from "../src/domain/railway/editing/stationGroups.js";
import type { RailwayStation, StationId } from "../src/domain/railway/types.js";

export interface StationSelection {
  primaryId: StationId | null;
  stationIds: StationId[];
}

export type StationSelectionMode = "single" | "group" | "toggle-group";

/**
 * 未選択状態を生成する。
 */
export function createEmptyStationSelection(): StationSelection {
  return { primaryId: null, stationIds: [] };
}

/**
 * 駅の選択状態を更新する。
 */
export function updateStationSelection(
  stations: readonly RailwayStation[],
  current: StationSelection,
  stationId: StationId | null,
  mode: StationSelectionMode,
): StationSelection {
  if (stationId === null) {
    return createEmptyStationSelection();
  }

  const target = stations.find((station) => station.id === stationId);
  if (!target) {
    return createEmptyStationSelection();
  }

  if (mode === "single") {
    return { primaryId: stationId, stationIds: [stationId] };
  }

  const memberIds = getStationGroupMembers(stations, stationId)
    .map((station) => station.id);

  if (mode === "group") {
    return { primaryId: stationId, stationIds: memberIds };
  }

  const existing = new Set(current.stationIds);
  const allSelected = memberIds.every((id) => existing.has(id));

  if (allSelected) {
    const removed = new Set(memberIds);
    const stationIds = current.stationIds.filter((id) => !removed.has(id));
    const primaryId =
      current.primaryId !== null && stationIds.includes(current.primaryId)
        ? current.primaryId
        : stationIds.at(-1) ?? null;

    return { primaryId, stationIds };
  }

  return {
    primaryId: stationId,
    stationIds: [...new Set([...current.stationIds, ...memberIds])],
  };
}

/**
 * 統合駅を1駅として数える。
 */
export function countStationIdentities(
  stations: readonly RailwayStation[],
): number {
  return new Set(stations.map((station) =>
    station.groupId === undefined
      ? `station:${station.id}`
      : `group:${station.groupId}`,
  )).size;
}