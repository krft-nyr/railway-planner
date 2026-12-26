import { normalizeAnchor } from "../anchor.js";

import { validateEditState } from "./state.js";

import {
  splitSegment,
  remapAnchorAfterSplit,
} from "./split.js";

import { addSegment } from "./topology.js";

import type {
  Coordinate,
  RailwayAnchor,
  RailwayEditState,
  RailwaySegment,
  RailwayStatus,
  NodeId,
  SegmentId,
  SegmentSplitIds,
  SegmentSplitMapping,
} from "../types.js";

export interface ConnectAnchorsOptions {
  segmentId: SegmentId;

  /**
   * 起点及び終点を除いた新線の座標列。
   */
  intermediateCoordinates?: Coordinate[];

  status?: RailwayStatus;

  /**
   * 起点側のSegment分割に使用するID。
   */
  fromSplit?: SegmentSplitIds;

  /**
   * 終点側のSegment分割に使用するID。
   */
  toSplit?: SegmentSplitIds;
}

export interface ConnectAnchorsResult {
  state: RailwayEditState;

  segmentId: SegmentId;

  fromNodeId: NodeId;
  toNodeId: NodeId;

  splits: SegmentSplitMapping[];
}

interface MaterializedAnchor {
  state: RailwayEditState;
  nodeId: NodeId;

  mapping?: SegmentSplitMapping;
}

/**
 * Anchorを永続的なNodeに変換する。
 *
 * 既存Nodeであればそのまま使用し、
 * Segment途中であれば分割する。
 */
function materializeAnchor(
  state: RailwayEditState,
  anchor: RailwayAnchor,
  ids?: SegmentSplitIds,
): MaterializedAnchor {
  const index = validateEditState(state);

  const normalized = normalizeAnchor(
    index,
    anchor,
  );

  if (normalized.type === "node") {
    return {
      state,
      nodeId: normalized.nodeId,
    };
  }

  if (!ids) {
    throw new Error(
      "Split IDs are required for an interior anchor.",
    );
  }

  const result = splitSegment(
    state,
    normalized.segmentId,
    normalized.offsetM,
    ids,
  );

  return {
    state: result.state,

    nodeId: result.mapping.splitNodeId,

    mapping: result.mapping,
  };
}

/**
 * 任意のAnchor間に新しいSegmentを建設する。
 */
export function connectAnchors(
  state: RailwayEditState,
  from: RailwayAnchor,
  to: RailwayAnchor,
  options: ConnectAnchorsOptions,
): ConnectAnchorsResult {
  const originalIndex = validateEditState(state);

  const normalizedFrom = normalizeAnchor(
    originalIndex,
    from,
  );

  const normalizedTo = normalizeAnchor(
    originalIndex,
    to,
  );

  if (
    !options.segmentId ||
    originalIndex.segments.has(options.segmentId)
  ) {
    throw new Error(
      `Invalid or duplicate segment: ${options.segmentId}`,
    );
  }

  const splits: SegmentSplitMapping[] = [];

  // 起点側をNode化する。

  const fromResult = materializeAnchor(
    state,
    normalizedFrom,
    options.fromSplit,
  );

  let nextState = fromResult.state;

  let targetAnchor = normalizedTo;

  if (fromResult.mapping) {
    splits.push(fromResult.mapping);

    /**
     * 両Anchorが同じSegment上に存在する場合、
     * 起点側の分割によって終点側Anchorも変化する。
     */
    targetAnchor = remapAnchorAfterSplit(
      targetAnchor,
      fromResult.mapping,
    );
  }

  // 終点側をNode化する。

  const toResult = materializeAnchor(
    nextState,
    targetAnchor,
    options.toSplit,
  );

  nextState = toResult.state;

  if (toResult.mapping) {
    splits.push(toResult.mapping);
  }

  if (fromResult.nodeId === toResult.nodeId) {
    throw new Error(
      "Cannot connect a node to itself.",
    );
  }

  const index = validateEditState(nextState);

  const start = index.nodes.get(
    fromResult.nodeId,
  )!;

  const end = index.nodes.get(
    toResult.nodeId,
  )!;

  // 新線の起終点座標は接続Nodeから取得する。

  const coordinates: Coordinate[] = [
    [...start.coordinate],

    ...(options.intermediateCoordinates ?? [])
      .map(
        (coordinate): Coordinate => [
          ...coordinate,
        ],
      ),

    [...end.coordinate],
  ];

  const newSegment: RailwaySegment = {
    id: options.segmentId,

    startNodeId: start.id,
    endNodeId: end.id,

    coordinates,

    status: options.status ?? "planned",

    source: {
      type: "custom",
    },
  };

  nextState = addSegment(
    nextState,
    newSegment,
  );

  return {
    state: nextState,

    segmentId: newSegment.id,

    fromNodeId: start.id,
    toNodeId: end.id,

    splits,
  };
}