import {
  assertCoordinate,
  coordinatesEqual,
  createGeometry,
} from "./geometry.js";

import type {
  RailwayGeometry,
} from "./geometry.js";

import type {
  NodeId,
  SegmentId,
  LineId,
  RailwayNode,
  RailwaySegment,
  RailwayLine,
  RailwayNetwork,
} from "./types.js";

export interface IndexedSegment {
  segment: RailwaySegment;
  geometry: RailwayGeometry;
}

export interface IndexedLineSegment {
  segmentId: SegmentId;
  reversed: boolean;
  startOffsetM: number;
  endOffsetM: number;
}

export interface IndexedLine {
  line: RailwayLine;

  lengthM: number;

  segments: IndexedLineSegment[];

  nodeOffsets: ReadonlyMap<NodeId, number>;

  segmentOffsets: ReadonlyMap<
    SegmentId,
    IndexedLineSegment
  >;
}

export interface RailwayNetworkIndex {
  nodes: ReadonlyMap<NodeId, RailwayNode>;

  segments: ReadonlyMap<
    SegmentId,
    IndexedSegment
  >;

  lines: ReadonlyMap<LineId, IndexedLine>;

  connections: ReadonlyMap<
    NodeId,
    readonly SegmentId[]
  >;
}

export function buildNetwork(
  network: RailwayNetwork,
): RailwayNetworkIndex {
  const nodes = new Map<NodeId, RailwayNode>();

  const segments = new Map<
    SegmentId,
    IndexedSegment
  >();

  const lines = new Map<LineId, IndexedLine>();

  const connections = new Map<
    NodeId,
    SegmentId[]
  >();

  // Nodeを登録する。

  for (const node of network.nodes) {
    if (!node.id || nodes.has(node.id)) {
      throw new Error(
        `Invalid or duplicate node: ${node.id}`,
      );
    }

    assertCoordinate(node.coordinate);

    nodes.set(node.id, node);
    connections.set(node.id, []);
  }

  // Segmentを登録する。

  for (const segment of network.segments) {
    if (!segment.id || segments.has(segment.id)) {
      throw new Error(
        `Invalid or duplicate segment: ${segment.id}`,
      );
    }

    const start = nodes.get(segment.startNodeId);
    const end = nodes.get(segment.endNodeId);

    if (!start || !end) {
      throw new Error(
        `Missing segment endpoint: ${segment.id}`,
      );
    }

    if (start.id === end.id) {
      throw new Error(
        `Self-loop segment: ${segment.id}`,
      );
    }

    const geometry = createGeometry(
      segment.coordinates,
    );

    if (
      !coordinatesEqual(
        geometry.coordinates[0],
        start.coordinate,
      ) ||
      !coordinatesEqual(
        geometry.coordinates.at(-1)!,
        end.coordinate,
      )
    ) {
      throw new Error(
        `Endpoint mismatch: ${segment.id}`,
      );
    }

    segments.set(segment.id, {
      segment,
      geometry,
    });

    connections.get(start.id)!.push(segment.id);
    connections.get(end.id)!.push(segment.id);
  }

  // 路線を登録する。

  for (const line of network.lines) {
    if (!line.id || lines.has(line.id)) {
      throw new Error(
        `Invalid or duplicate line: ${line.id}`,
      );
    }

    if (line.segments.length === 0) {
      throw new Error(`Empty line: ${line.id}`);
    }

    const indexedSegments: IndexedLineSegment[] = [];

    const nodeOffsets = new Map<NodeId, number>();

    const segmentOffsets = new Map<
      SegmentId,
      IndexedLineSegment
    >();

    let lengthM = 0;
    let previousNodeId: NodeId | null = null;

    for (const reference of line.segments) {
      const indexed = segments.get(
        reference.segmentId,
      );

      if (!indexed) {
        throw new Error(
          `Unknown segment: ${reference.segmentId}`,
        );
      }

      if (segmentOffsets.has(reference.segmentId)) {
        throw new Error(
          `Repeated segment: ${line.id}`,
        );
      }

      const { segment, geometry } = indexed;

      const startNodeId = reference.reversed
        ? segment.endNodeId
        : segment.startNodeId;

      const endNodeId = reference.reversed
        ? segment.startNodeId
        : segment.endNodeId;

      if (
        previousNodeId !== null &&
        previousNodeId !== startNodeId
      ) {
        throw new Error(
          `Disconnected line: ${line.id}`,
        );
      }

      if (nodeOffsets.has(endNodeId)) {
        throw new Error(
          `Repeated node: ${line.id}`,
        );
      }

      const entry: IndexedLineSegment = {
        segmentId: reference.segmentId,
        reversed: reference.reversed,
        startOffsetM: lengthM,
        endOffsetM: lengthM + geometry.lengthM,
      };

      nodeOffsets.set(startNodeId, lengthM);

      lengthM += geometry.lengthM;

      nodeOffsets.set(endNodeId, lengthM);

      indexedSegments.push(entry);

      segmentOffsets.set(
        reference.segmentId,
        entry,
      );

      previousNodeId = endNodeId;
    }

    lines.set(line.id, {
      line,
      lengthM,
      segments: indexedSegments,
      nodeOffsets,
      segmentOffsets,
    });
  }

  return {
    nodes,
    segments,
    lines,
    connections,
  };
}