import type {
  RailwayStation,
  StationGroupId,
  StationId,
} from "../types.js";

export interface MergeStationsOptions {
  groupId: StationGroupId;
  name?: string;
}

/**
 * 指定駅と同じグループに所属する駅を取得する。
 */
export function getStationGroupMembers(
  stations: readonly RailwayStation[],
  stationId: StationId,
): RailwayStation[] {
  const target = stations.find((station) => station.id === stationId);
  if (!target) {
    return [];
  }
  if (target.groupId === undefined) {
    return [target];
  }
  return stations.filter((station) => station.groupId === target.groupId);
}

/**
 * 選択された駅をグループ単位に展開する。
 */
export function expandStationSelection(
  stations: readonly RailwayStation[],
  stationIds: readonly StationId[],
): RailwayStation[] {
  const ids = new Set<StationId>();
  for (const stationId of stationIds) {
    const members = getStationGroupMembers(stations, stationId);
    if (members.length === 0) {
      return [];
    }
    for (const member of members) {
      ids.add(member.id);
    }
  }
  return stations.filter((station) => ids.has(station.id));
}

/**
 * 駅のグループ所属を解除する。
 */
function withoutGroup(station: RailwayStation): RailwayStation {
  const next = { ...station };
  delete next.groupId;
  return next;
}

/**
 * 複数の駅、または駅グループを統合する。
 */
export function mergeStations(
  stations: RailwayStation[],
  stationIds: readonly StationId[],
  options: MergeStationsOptions,
): RailwayStation[] {
  const selected = expandStationSelection(stations, stationIds);
  const identities = new Set(
    selected.map((station) =>
      station.groupId === undefined
        ? `station:${station.id}`
        : `group:${station.groupId}`,
    ),
  );
  const name = options.name?.trim();
  if (
    identities.size < 2 ||
    selected.some((station) => station.placement === "draft") ||
    !options.groupId.trim() ||
    (options.name !== undefined && !name)
  ) {
    return stations;
  }
  const ids = new Set(selected.map((station) => station.id));
  if (stations.some((station) =>
    station.groupId === options.groupId && !ids.has(station.id)
  )) {
    return stations;
  }
  return stations.map((station) =>
    ids.has(station.id)
      ? { ...station, groupId: options.groupId, name: name ?? station.name }
      : station,
  );
}

/**
 * 指定駅が所属するグループを分割する。
 */
export function splitStationGroup(
  stations: RailwayStation[],
  stationId: StationId,
): RailwayStation[] {
  const members = getStationGroupMembers(stations, stationId);
  const groupId = members[0]?.groupId;
  if (groupId === undefined) {
    return stations;
  }
  return stations.map((station) =>
    station.groupId === groupId ? withoutGroup(station) : station,
  );
}

/**
 * 所属駅が1つになったグループを解除する。
 */
export function removeSingletonStationGroups(
  stations: RailwayStation[],
): RailwayStation[] {
  const counts = new Map<StationGroupId, number>();
  for (const station of stations) {
    if (station.groupId !== undefined) {
      counts.set(station.groupId, (counts.get(station.groupId) ?? 0) + 1);
    }
  }
  return stations.map((station) =>
    station.groupId !== undefined && counts.get(station.groupId) === 1
      ? withoutGroup(station)
      : station,
  );
}