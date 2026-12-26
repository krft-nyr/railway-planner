import {
  assertCoordinate,
  assertOffset,
  coordinateAt,
  snapToGeometry,
} from "./geometry.js";

import type {
  RailwayNetworkIndex,
  IndexedLine,
} from "./network.js";

import type {
  Coordinate,
  RailwayAnchor,
  SegmentId,
} from "./types.js";

export interface RailwaySnapResult {
  anchor: RailwayAnchor;
  segmentId: SegmentId;
  coordinate: Coordinate;
  distanceM: number;
}

/**
 * Segment端点にあるAnchorを
 * Node Anchorに統一する。
 */
export function normalizeAnchor(
  index: RailwayNetworkIndex,
  anchor: RailwayAnchor,
): RailwayAnchor {
  if (anchor.type === "node") {
    if (!index.nodes.has(anchor.nodeId)) {
      throw new Error(
        `Unknown node: ${anchor.nodeId}`,
      );
    }

    return { ...anchor };
  }

  const indexed = index.segments.get(
    anchor.segmentId,
  );

  if (!indexed) {
    throw new Error(
      `Unknown segment: ${anchor.segmentId}`,
    );
  }

  const { segment, geometry } = indexed;

  assertOffset(geometry, anchor.offsetM);

  if (anchor.offsetM === 0) {
    return {
      type: "node",
      nodeId: segment.startNodeId,
    };
  }

  if (anchor.offsetM === geometry.lengthM) {
    return {
      type: "node",
      nodeId: segment.endNodeId,
    };
  }

  return { ...anchor };
}

/**
 * Anchorの座標を取得する。
 */
export function anchorCoordinate(
  index: RailwayNetworkIndex,
  anchor: RailwayAnchor,
): Coordinate {
  const normalized = normalizeAnchor(
    index,
    anchor,
  );

  if (normalized.type === "node") {
    return [
      ...index.nodes.get(normalized.nodeId)!
        .coordinate,
    ];
  }

  const indexed = index.segments.get(
    normalized.segmentId,
  )!;

  return coordinateAt(
    indexed.geometry,
    normalized.offsetM,
  );
}

/**
 * 路線起点からAnchorまでの距離を取得する。
 *
 * 路線に属さない場合はnull。
 */
export function anchorOffsetOnLine(
  index: RailwayNetworkIndex,
  line: IndexedLine,
  anchor: RailwayAnchor,
): number | null {
  const normalized = normalizeAnchor(
    index,
    anchor,
  );

  if (normalized.type === "node") {
    return (
      line.nodeOffsets.get(normalized.nodeId) ??
      null
    );
  }

  const reference = line.segmentOffsets.get(
    normalized.segmentId,
  );

  if (!reference) {
    return null;
  }

  const geometry = index.segments.get(
    normalized.segmentId,
  )!.geometry;

  const offsetM = reference.reversed
    ? geometry.lengthM - normalized.offsetM
    : normalized.offsetM;

  return reference.startOffsetM + offsetM;
}

/**
 * スナップ候補を距離順に取得する。
 */
export function findSnapCandidates(
  index: RailwayNetworkIndex,
  coordinate: Coordinate,
  maxDistanceM = 100,
  allowedSegments?: ReadonlySet<SegmentId>,
): RailwaySnapResult[] {
  assertCoordinate(coordinate);

  if (
    !Number.isFinite(maxDistanceM) ||
    maxDistanceM < 0
  ) {
    throw new Error("Invalid snap distance.");
  }

  const candidates: RailwaySnapResult[] = [];

  for (const [segmentId, indexed] of index.segments) {
    if (
      allowedSegments &&
      !allowedSegments.has(segmentId)
    ) {
      continue;
    }

    const snapped = snapToGeometry(
      indexed.geometry,
      coordinate,
    );

    if (snapped.distanceM > maxDistanceM) {
      continue;
    }

    candidates.push({
      segmentId,

      anchor: normalizeAnchor(index, {
        type: "segment",
        segmentId,
        offsetM: snapped.offsetM,
      }),

      coordinate: snapped.coordinate,
      distanceM: snapped.distanceM,
    });
  }

  return candidates.sort(
    (a, b) =>
      a.distanceM - b.distanceM ||
      a.segmentId.localeCompare(b.segmentId),
  );
}

/**
 * 最も近い線路にスナップする。
 */
export function snapToNetwork(
  index: RailwayNetworkIndex,
  coordinate: Coordinate,
  maxDistanceM = 100,
  allowedSegments?: ReadonlySet<SegmentId>,
): RailwaySnapResult | null {
  return (
    findSnapCandidates(
      index,
      coordinate,
      maxDistanceM,
      allowedSegments,
    )[0] ?? null
  );
}