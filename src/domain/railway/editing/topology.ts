import { normalizeAnchor } from "../anchor.js";

import { removeSingletonStationGroups } from "./stationGroups.js";

import {
  validateEditState,
  checkedEditState,
} from "./state.js";

import type {
  RailwayEditState,
  RailwayNode,
  RailwaySegment,
  RailwayLine,
  RailwayStation,
  RailwayLineSegment,
  NodeId,
  SegmentId,
  LineId,
} from "../types.js";

export interface DeleteSegmentOptions {
  /**
   * 削除対象Segment上の駅も削除するか。
   *
   * falseの場合は駅が存在すると削除を拒否する。
   */
  deleteStations?: boolean;
}

/**
 * Nodeを追加する。
 */
export function addNode(
  state: RailwayEditState,
  node: RailwayNode,
): RailwayEditState {
  return checkedEditState({
    ...state,

    network: {
      ...state.network,

      nodes: [
        ...state.network.nodes,
        structuredClone(node),
      ],
    },
  });
}

/**
 * Segmentを追加する。
 */
export function addSegment(
  state: RailwayEditState,
  segment: RailwaySegment,
): RailwayEditState {
  return checkedEditState({
    ...state,

    network: {
      ...state.network,

      segments: [
        ...state.network.segments,
        structuredClone(segment),
      ],
    },
  });
}

/**
 * 路線を追加または更新する。
 */
export function setLine(
  state: RailwayEditState,
  line: RailwayLine,
): RailwayEditState {
  const exists = state.network.lines.some(
    (current) => current.id === line.id,
  );

  const nextLine = structuredClone(line);

  const lines = exists
    ? state.network.lines.map(
        (current) =>
          current.id === line.id
            ? nextLine
            : current,
      )
    : [
        ...state.network.lines,
        nextLine,
      ];

  return checkedEditState({
    ...state,

    network: {
      ...state.network,
      lines,
    },
  });
}

/**
 * 路線のみを削除する。
 *
 * Segmentや駅は削除しない。
 */
export function deleteLine(
  state: RailwayEditState,
  lineId: LineId,
): RailwayEditState {
  const index = validateEditState(state);

  if (!index.lines.has(lineId)) {
    throw new Error(
      `Unknown line: ${lineId}`,
    );
  }

  return checkedEditState({
    ...state,

    network: {
      ...state.network,

      lines: state.network.lines.filter(
        (line) => line.id !== lineId,
      ),
    },
  });
}

/**
 * 分割された路線の新しいIDを生成する。
 */
function allocateLineId(
  originalId: LineId,
  usedIds: Set<LineId>,
): LineId {
  let serial = 2;

  while (true) {
    const candidate =
      `${originalId}~${serial}`;

    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);

      return candidate;
    }

    serial++;
  }
}

/**
 * 削除対象Segmentによって途切れる路線を分割する。
 */
function removeSegmentFromLines(
  lines: readonly RailwayLine[],
  segmentId: SegmentId,
): RailwayLine[] {
  const usedIds = new Set(
    lines.map((line) => line.id),
  );

  const result: RailwayLine[] = [];

  for (const line of lines) {
    const position = line.segments.findIndex(
      (reference) =>
        reference.segmentId === segmentId,
    );

    // 削除対象Segmentを含まない路線。

    if (position === -1) {
      result.push(line);

      continue;
    }

    const groups: RailwayLineSegment[][] = [
      line.segments.slice(0, position),
      line.segments.slice(position + 1),
    ].filter(
      (group) => group.length > 0,
    );

    groups.forEach((segments, index) => {
      result.push({
        ...line,

        id: index === 0
          ? line.id
          : allocateLineId(line.id, usedIds),

        segments,
      });
    });
  }

  return result;
}

/**
 * Segmentを削除する。
 *
 * 削除によって途切れた路線は分割する。
 * 不要になったNodeは自動削除しない。
 */
export function deleteSegment(
  state: RailwayEditState,
  segmentId: SegmentId,
  options: DeleteSegmentOptions = {},
): RailwayEditState {
  const index = validateEditState(state);

  if (!index.segments.has(segmentId)) {
    throw new Error(
      `Unknown segment: ${segmentId}`,
    );
  }

  const stations: RailwayStation[] = [];

  for (const station of state.stations) {
    const anchor = normalizeAnchor(
      index,
      station.anchor,
    );

    const belongsToSegment =
      anchor.type === "segment" &&
      anchor.segmentId === segmentId;

    if (belongsToSegment) {
      if (!options.deleteStations) {
        throw new Error(
          `Segment contains station: ${station.id}`,
        );
      }

      continue;
    }

    stations.push({
      ...station,
      anchor,
    });
  }

  return checkedEditState({
    network: {
      ...state.network,

      segments: state.network.segments.filter(
        (segment) =>
          segment.id !== segmentId,
      ),

      lines: removeSegmentFromLines(
        state.network.lines,
        segmentId,
      ),
    },

    stations: removeSingletonStationGroups(stations),
  });
}

/**
 * 未接続かつ駅が存在しないNodeを削除する。
 */
export function deleteNode(
  state: RailwayEditState,
  nodeId: NodeId,
): RailwayEditState {
  const index = validateEditState(state);

  if (!index.nodes.has(nodeId)) {
    throw new Error(
      `Unknown node: ${nodeId}`,
    );
  }

  const connections =
    index.connections.get(nodeId) ?? [];

  if (connections.length > 0) {
    throw new Error(
      `Node is still connected: ${nodeId}`,
    );
  }

  for (const station of state.stations) {
    const anchor = normalizeAnchor(
      index,
      station.anchor,
    );

    if (
      anchor.type === "node" &&
      anchor.nodeId === nodeId
    ) {
      throw new Error(
        `Node contains station: ${station.id}`,
      );
    }
  }

  return checkedEditState({
    ...state,

    network: {
      ...state.network,

      nodes: state.network.nodes.filter(
        (node) => node.id !== nodeId,
      ),
    },
  });
}