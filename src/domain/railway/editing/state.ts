import { buildNetwork } from "../network.js";

import { normalizeAnchor } from "../anchor.js";

import type {
  RailwayNetworkIndex,
} from "../network.js";

import type {
  RailwayEditState,
  StationId,
} from "../types.js";

/**
 * ネットワーク及び駅の整合性を検証する。
 *
 * 不正な状態の場合は例外を発生させる。
 */
export function validateEditState(
  state: RailwayEditState,
): RailwayNetworkIndex {
  const index = buildNetwork(state.network);

  const stationIds = new Set<StationId>();

  for (const station of state.stations) {
    if (
      !station.id ||
      stationIds.has(station.id)
    ) {
      throw new Error(
        `Invalid or duplicate station: ${station.id}`,
      );
    }

    normalizeAnchor(
      index,
      station.anchor,
    );

    stationIds.add(station.id);
  }

  return index;
}

/**
 * 編集結果を検証して返す。
 */
export function checkedEditState(
  state: RailwayEditState,
): RailwayEditState {
  validateEditState(state);

  return state;
}