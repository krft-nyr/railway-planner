import { createHash } from "node:crypto";

import {
  buildNetwork,
} from "../../domain/railway/network.js";

import type {
  RailwayNetwork,
  RailwayNode,
  RailwaySegment,
  RailwayLine,
  RailwayLineSegment,
  RailwayStatus,
  Coordinate,
} from "../../domain/railway/types.js";

import type {
  RepresentativeLine,
  PhysicalEdge,
} from "./types.js";

interface SharedEdge {
  status: RailwayStatus;
  wayIds: Set<number>;
  relationIds: Set<number>;
}

function logicalNodeId(
  osmNodeId: number,
): string {
  return `osm-node:${osmNodeId}`;
}

/**
 * Edgeの方向に依存しない識別子。
 */
function edgeKey(
  from: number,
  to: number,
): string {
  const a = Math.min(from, to);
  const b = Math.max(from, to);

  return `${a}:${b}`;
}

function segmentIdFromKey(
  key: string,
): string {
  const hash = createHash("sha256")
    .update(key)
    .digest("hex")
    .slice(0, 24);

  return `osm-segment:${hash}`;
}

export function buildLogicalNetwork(
  representatives: readonly RepresentativeLine[],
): RailwayNetwork {
  const coordinates = new Map<number, Coordinate>();

  const connections = new Map<
    number,
    Set<string>
  >();

  const sharedEdges = new Map<
    string,
    SharedEdge
  >();

  const cutNodes = new Set<number>();

  function registerCoordinate(
    nodeId: number,
    coordinate: Coordinate,
  ): void {
    const existing = coordinates.get(nodeId);

    if (
      existing &&
      (
        existing[0] !== coordinate[0] ||
        existing[1] !== coordinate[1]
      )
    ) {
      throw new Error(
        `Conflicting OSM node coordinates: ${nodeId}`,
      );
    }

    coordinates.set(nodeId, [...coordinate]);
  }

  function registerConnection(
    nodeId: number,
    key: string,
  ): void {
    let edges = connections.get(nodeId);

    if (!edges) {
      edges = new Set();

      connections.set(nodeId, edges);
    }

    edges.add(key);
  }

  // 選択された物理経路を統合する。

  for (const line of representatives) {
    cutNodes.add(line.nodeIds[0]);
    cutNodes.add(line.nodeIds.at(-1)!);

    for (const edge of line.edges) {
      const key = edgeKey(
        edge.from.id,
        edge.to.id,
      );

      registerCoordinate(
        edge.from.id,
        edge.from.coordinate,
      );

      registerCoordinate(
        edge.to.id,
        edge.to.coordinate,
      );

      registerConnection(edge.from.id, key);
      registerConnection(edge.to.id, key);

      const existing = sharedEdges.get(key);

      if (existing) {
        if (existing.status !== edge.status) {
          throw new Error(
            `Conflicting railway status on edge ${key}`,
          );
        }

        existing.wayIds.add(edge.wayId);

        existing.relationIds.add(line.relationId);
      } else {
        sharedEdges.set(key, {
          status: edge.status,

          wayIds: new Set([edge.wayId]),

          relationIds: new Set([
            line.relationId,
          ]),
        });
      }
    }
  }

  // 分岐点・終端・状態変化地点を特定する。

  for (const [nodeId, edges] of connections) {
    if (edges.size !== 2) {
      cutNodes.add(nodeId);
    }

    const statuses = new Set(
      [...edges].map(
        (key) => sharedEdges.get(key)!.status,
      ),
    );

    if (statuses.size > 1) {
      cutNodes.add(nodeId);
    }
  }

  const nodes: RailwayNode[] = [];

  for (const nodeId of cutNodes) {
    nodes.push({
      id: logicalNodeId(nodeId),

      coordinate: [
        ...coordinates.get(nodeId)!,
      ],
    });
  }

  const segments = new Map<
    string,
    RailwaySegment
  >();

  const lines: RailwayLine[] = [];

  /**
   * 連続したPhysicalEdge列から
   * 論理Segmentを生成する。
   */
  function createSegmentReference(
    edges: readonly PhysicalEdge[],
  ): RailwayLineSegment {
    const forwardNodeIds = [
      edges[0].from.id,

      ...edges.map((edge) => edge.to.id),
    ];

    const reverseNodeIds = [
      ...forwardNodeIds,
    ].reverse();

    const forwardKey = JSON.stringify(
      forwardNodeIds,
    );

    const reverseKey = JSON.stringify(
      reverseNodeIds,
    );

    const reversed = reverseKey < forwardKey;

    const canonicalNodeIds = reversed
      ? reverseNodeIds
      : forwardNodeIds;

    const canonicalKey = reversed
      ? reverseKey
      : forwardKey;

    const segmentId = segmentIdFromKey(
      canonicalKey,
    );

    // 同じ物理経路が既にSegment化されていれば
    // そのSegmentを共有する。

    if (!segments.has(segmentId)) {
      const wayIds = new Set<number>();
      const relationIds = new Set<number>();

      for (const edge of edges) {
        const metadata = sharedEdges.get(
          edgeKey(edge.from.id, edge.to.id),
        )!;

        for (const id of metadata.wayIds) {
          wayIds.add(id);
        }

        for (const id of metadata.relationIds) {
          relationIds.add(id);
        }
      }

      const segment: RailwaySegment = {
        id: segmentId,

        startNodeId: logicalNodeId(
          canonicalNodeIds[0],
        ),

        endNodeId: logicalNodeId(
          canonicalNodeIds.at(-1)!,
        ),

        coordinates: canonicalNodeIds.map(
          (nodeId): Coordinate => [
            ...coordinates.get(nodeId)!,
          ],
        ),

        status: edges[0].status,

        source: {
          type: "osm",

          wayIds: [...wayIds].sort(
            (a, b) => a - b,
          ),

          relationIds: [...relationIds].sort(
            (a, b) => a - b,
          ),
        },
      };

      segments.set(segmentId, segment);
    }

    return {
      segmentId,
      reversed,
    };
  }

  // 路線ごとに必要な地点でSegmentを区切る。

  for (const representative of representatives) {
    const references: RailwayLineSegment[] = [];

    let pending: PhysicalEdge[] = [];

    for (const edge of representative.edges) {
      pending.push(edge);

      if (!cutNodes.has(edge.to.id)) {
        continue;
      }

      references.push(
        createSegmentReference(pending),
      );

      pending = [];
    }

    if (pending.length > 0) {
      throw new Error(
        `Unterminated logical line: ${representative.id}`,
      );
    }

    lines.push({
      id: representative.id,
      name: representative.name,
      segments: references,
    });
  }

  const network: RailwayNetwork = {
    nodes,
    segments: [...segments.values()],
    lines,
  };

  // L-1の既存サービスで整合性を検証する。

  buildNetwork(network);

  return network;
}