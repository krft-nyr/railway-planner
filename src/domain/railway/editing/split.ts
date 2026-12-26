import {
  assertOffset,
  coordinateAt,
  createGeometry,
  sliceGeometry,
} from "../geometry.js";

import { normalizeAnchor } from "../anchor.js";

import {
  validateEditState,
  checkedEditState,
} from "./state.js";

import type {
  RailwayEditState,
  RailwaySegment,
  RailwayNode,
  RailwayAnchor,
  RailwayLineSegment,
  SegmentId,
  SegmentSplitIds,
  SegmentSplitMapping,
  SegmentSplitResult,
} from "../types.js";

/**
 * 極端に短いSegmentの生成を防ぐ。
 */
const MIN_SEGMENT_LENGTH_M = 0.001;

/**
 * Segment分割前のAnchorを
 * 分割後のネットワークに対応させる。
 */
export function remapAnchorAfterSplit(
  anchor: RailwayAnchor,
  mapping: SegmentSplitMapping,
): RailwayAnchor {
  if (
    anchor.type !== "segment" ||
    anchor.segmentId !== mapping.oldSegmentId
  ) {
    return { ...anchor };
  }

  const offsetM = anchor.offsetM;

  if (
    !Number.isFinite(offsetM) ||
    offsetM < 0 ||
    offsetM > mapping.originalLengthM
  ) {
    throw new Error("Invalid anchor offset.");
  }

  // 元のSegment起点。

  if (offsetM === 0) {
    return {
      type: "node",
      nodeId: mapping.startNodeId,
    };
  }

  // 元のSegment終点。

  if (offsetM === mapping.originalLengthM) {
    return {
      type: "node",
      nodeId: mapping.endNodeId,
    };
  }

  // 分割地点に存在する駅。

  if (offsetM === mapping.splitOffsetM) {
    return {
      type: "node",
      nodeId: mapping.splitNodeId,
    };
  }

  // 分割地点より起点側。

  if (offsetM < mapping.splitOffsetM) {
    const ratio =
      offsetM / mapping.splitOffsetM;

    return {
      type: "segment",
      segmentId: mapping.firstSegmentId,

      offsetM:
        mapping.firstLengthM * ratio,
    };
  }

  // 分割地点より終点側。

  const ratio =
    (offsetM - mapping.splitOffsetM) /
    (
      mapping.originalLengthM -
      mapping.splitOffsetM
    );

  return {
    type: "segment",
    segmentId: mapping.secondSegmentId,

    offsetM:
      mapping.secondLengthM * ratio,
  };
}

/**
 * 路線上のSegment参照を
 * 分割後のSegment参照に置き換える。
 */
function replaceLineSegment(
  reference: RailwayLineSegment,
  mapping: SegmentSplitMapping,
): RailwayLineSegment[] {
  if (
    reference.segmentId !== mapping.oldSegmentId
  ) {
    return [reference];
  }

  if (!reference.reversed) {
    return [
      {
        segmentId: mapping.firstSegmentId,
        reversed: false,
      },
      {
        segmentId: mapping.secondSegmentId,
        reversed: false,
      },
    ];
  }

  return [
    {
      segmentId: mapping.secondSegmentId,
      reversed: true,
    },
    {
      segmentId: mapping.firstSegmentId,
      reversed: true,
    },
  ];
}

/**
 * 指定Segmentを指定距離地点で分割する。
 */
export function splitSegment(
  state: RailwayEditState,
  segmentId: SegmentId,
  offsetM: number,
  ids: SegmentSplitIds,
): SegmentSplitResult {
  const index = validateEditState(state);

  const indexed = index.segments.get(segmentId);

  if (!indexed) {
    throw new Error(
      `Unknown segment: ${segmentId}`,
    );
  }

  const { segment, geometry } = indexed;

  assertOffset(geometry, offsetM);

  if (
    offsetM < MIN_SEGMENT_LENGTH_M ||
    geometry.lengthM - offsetM <
      MIN_SEGMENT_LENGTH_M
  ) {
    throw new Error(
      "Split point is too close to a segment endpoint.",
    );
  }

  if (!ids.nodeId || index.nodes.has(ids.nodeId)) {
    throw new Error(
      `Invalid or duplicate node: ${ids.nodeId}`,
    );
  }

  if (
    !ids.firstSegmentId ||
    !ids.secondSegmentId ||
    ids.firstSegmentId === ids.secondSegmentId ||
    index.segments.has(ids.firstSegmentId) ||
    index.segments.has(ids.secondSegmentId)
  ) {
    throw new Error(
      "Invalid or duplicate split segment IDs.",
    );
  }

  // 分割地点の座標。

  const coordinate = coordinateAt(
    geometry,
    offsetM,
  );

  // 起点側の線形。

  const firstCoordinates = sliceGeometry(
    geometry,
    0,
    offsetM,
  );

  // 終点側の線形。

  const secondCoordinates = sliceGeometry(
    geometry,
    offsetM,
    geometry.lengthM,
  );

  // 両方のSegmentとNodeの座標を統一する。

  firstCoordinates[
    firstCoordinates.length - 1
  ] = [...coordinate];

  secondCoordinates[0] = [...coordinate];

  const firstGeometry = createGeometry(
    firstCoordinates,
  );

  const secondGeometry = createGeometry(
    secondCoordinates,
  );

  if (
    firstGeometry.lengthM < MIN_SEGMENT_LENGTH_M ||
    secondGeometry.lengthM < MIN_SEGMENT_LENGTH_M
  ) {
    throw new Error(
      "Split geometry is too short.",
    );
  }

  const node: RailwayNode = {
    id: ids.nodeId,
    coordinate: [...coordinate],
  };

  const firstSegment: RailwaySegment = {
    ...segment,

    id: ids.firstSegmentId,

    endNodeId: ids.nodeId,

    coordinates: firstGeometry.coordinates,

    source: structuredClone(segment.source),
  };

  const secondSegment: RailwaySegment = {
    ...segment,

    id: ids.secondSegmentId,

    startNodeId: ids.nodeId,

    coordinates: secondGeometry.coordinates,

    source: structuredClone(segment.source),
  };

  const mapping: SegmentSplitMapping = {
    oldSegmentId: segmentId,

    startNodeId: segment.startNodeId,
    endNodeId: segment.endNodeId,

    splitNodeId: ids.nodeId,

    firstSegmentId: ids.firstSegmentId,
    secondSegmentId: ids.secondSegmentId,

    originalLengthM: geometry.lengthM,
    splitOffsetM: offsetM,

    firstLengthM: firstGeometry.lengthM,
    secondLengthM: secondGeometry.lengthM,
  };

  const nextState: RailwayEditState = {
    network: {
      ...state.network,

      nodes: [
        ...state.network.nodes,
        node,
      ],

      segments: state.network.segments.flatMap(
        (current) =>
          current.id === segmentId
            ? [firstSegment, secondSegment]
            : [current],
      ),

      lines: state.network.lines.map(
        (line) => ({
          ...line,

          segments: line.segments.flatMap(
            (reference) =>
              replaceLineSegment(
                reference,
                mapping,
              ),
          ),
        }),
      ),
    },

    stations: state.stations.map(
      (station) => ({
        ...station,

        anchor: remapAnchorAfterSplit(
          normalizeAnchor(
            index,
            station.anchor,
          ),
          mapping,
        ),
      }),
    ),
  };

  return {
    state: checkedEditState(nextState),
    mapping,
  };
}