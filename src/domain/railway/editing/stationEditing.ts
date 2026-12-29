import { checkedEditState } from "./state.js";

import {
  mergeStations,
  splitStationGroup,
  removeSingletonStationGroups,
} from "./stationGroups.js";

import type {
  RailwayEditState,
  RailwayStation,
  StationId,
  StationGroupId,
} from "../types.js";

export interface StationEditSnapshot {
  data: RailwayEditState;
  pendingDeletionIds: StationId[];
}

export interface StationEditHistory {
  past: StationEditSnapshot[];
  present: StationEditSnapshot;
  future: StationEditSnapshot[];
}

export type StationEditAction =
  | {
      type: "add-draft";
      station: Omit<RailwayStation, "placement" | "groupId">;
    }
  | {
      type: "rename";
      stationId: StationId;
      name: string;
    }
  | {
      type: "mark-deletion";
      stationId: StationId;
    }
  | {
      type: "resolve-placement";
      stationId?: StationId;
      confirm: boolean;
      name?: string;
    }
  | {
      type: "resolve-deletion";
      stationId?: StationId;
      confirm: boolean;
    }
  | {
      type: "merge-stations";
      stationIds: StationId[];
      groupId: StationGroupId;
      name?: string;
    }
  | {
      type: "split-station-group";
      stationId: StationId;
    };

/**
 * 駅編集履歴を初期化する。
 */
export function createStationEditHistory(
  data: RailwayEditState,
): StationEditHistory {
  return {
    past: [],
    present: {
      data: checkedEditState(data),
      pendingDeletionIds: [],
    },
    future: [],
  };
}

/**
 * 駅一覧を置き換える。
 */
function replaceStations(
  snapshot: StationEditSnapshot,
  stations: RailwayStation[],
): StationEditSnapshot {
  return {
    ...snapshot,
    data: {
      ...snapshot.data,
      stations,
    },
  };
}

/**
 * 駅編集操作を適用する。
 */
function reduceStationEdit(
  snapshot: StationEditSnapshot,
  action: StationEditAction,
): StationEditSnapshot {
  const stations = snapshot.data.stations;
  const pendingDeletionIds = snapshot.pendingDeletionIds;

  switch (action.type) {
    case "add-draft": {
      if (pendingDeletionIds.length > 0) {
        return snapshot;
      }

      if (stations.some((station) => station.id === action.station.id)) {
        return snapshot;
      }

      const name = action.station.name.trim();

      if (!name) {
        return snapshot;
      }

      const next = replaceStations(snapshot, [
        ...stations,
        {
          id: action.station.id,
          anchor: action.station.anchor,
          name,
          placement: "draft",
        },
      ]);

      checkedEditState(next.data);

      return next;
    }

    case "rename": {
      const name = action.name.trim();

      if (
        !name ||
        pendingDeletionIds.includes(action.stationId)
      ) {
        return snapshot;
      }

      const target = stations.find(
        (station) => station.id === action.stationId,
      );

      if (!target || target.name === name) {
        return snapshot;
      }

      return replaceStations(
        snapshot,
        stations.map((station) =>
          station.id === action.stationId
            ? { ...station, name }
            : station,
        ),
      );
    }

    case "merge-stations": {
      if (
        pendingDeletionIds.length > 0 ||
        stations.some((station) => station.placement === "draft")
      ) {
        return snapshot;
      }

      const next = mergeStations(
        stations,
        action.stationIds,
        {
          groupId: action.groupId,
          name: action.name,
        },
      );

      return next === stations
        ? snapshot
        : replaceStations(snapshot, next);
    }

    case "split-station-group": {
      if (
        pendingDeletionIds.length > 0 ||
        stations.some((station) => station.placement === "draft")
      ) {
        return snapshot;
      }

      const next = splitStationGroup(stations, action.stationId);

      return next === stations
        ? snapshot
        : replaceStations(snapshot, next);
    }

    case "mark-deletion": {
      if (stations.some((station) => station.placement === "draft")) {
        return snapshot;
      }

      const target = stations.find(
        (station) => station.id === action.stationId,
      );

      if (
        !target ||
        pendingDeletionIds.includes(target.id)
      ) {
        return snapshot;
      }

      return {
        ...snapshot,
        pendingDeletionIds: [
          ...pendingDeletionIds,
          target.id,
        ],
      };
    }

    case "resolve-placement": {
      const targets = new Set(
        stations
          .filter(
            (station) =>
              station.placement === "draft" &&
              (
                action.stationId === undefined ||
                station.id === action.stationId
              ),
          )
          .map((station) => station.id),
      );

      if (targets.size === 0) {
        return snapshot;
      }

      if (!action.confirm) {
        return replaceStations(
          snapshot,
          stations.filter((station) => !targets.has(station.id)),
        );
      }

      const name = action.name?.trim();

      if (action.name !== undefined && !name) {
        return snapshot;
      }

      return replaceStations(
        snapshot,
        stations.map((station) => {
          if (!targets.has(station.id)) {
            return station;
          }

          return {
            ...station,
            name: action.stationId === station.id && name
              ? name
              : station.name,
            placement: "planned",
          };
        }),
      );
    }

    case "resolve-deletion": {
      const targets = new Set(
        pendingDeletionIds.filter(
          (id) =>
            action.stationId === undefined ||
            id === action.stationId,
        ),
      );

      if (targets.size === 0) {
        return snapshot;
      }

      return {
        data: {
          ...snapshot.data,
          stations: action.confirm
            ? removeSingletonStationGroups(
                stations.filter((station) => !targets.has(station.id)),
              )
            : stations,
        },
        pendingDeletionIds: pendingDeletionIds.filter(
          (id) => !targets.has(id),
        ),
      };
    }
  }
}

/**
 * 編集操作を履歴へ記録する。
 */
export function applyStationEdit(
  history: StationEditHistory,
  action: StationEditAction,
): StationEditHistory {
  const next = reduceStationEdit(history.present, action);

  if (next === history.present) {
    return history;
  }

  return {
    past: [...history.past, history.present],
    present: next,
    future: [],
  };
}

/**
 * 直前の駅編集操作を取り消す。
 */
export function undoStationEdit(
  history: StationEditHistory,
): StationEditHistory {
  const previous = history.past.at(-1);

  if (!previous) {
    return history;
  }

  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

/**
 * 取り消した駅編集操作を再適用する。
 */
export function redoStationEdit(
  history: StationEditHistory,
): StationEditHistory {
  const next = history.future[0];

  if (!next) {
    return history;
  }

  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}