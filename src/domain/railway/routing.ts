import {
  normalizeAnchor,
  anchorCoordinate,
} from "./anchor.js";

import {
  sliceGeometry,
} from "./geometry.js";

import { MinHeap } from "./minHeap.js";

import type {
  RailwayNetworkIndex,
} from "./network.js";

import type {
  Coordinate,
  SegmentId,
  RailwayAnchor,
  RailwayStation,
  RailwayTraversal,
  RailwayRouteLeg,
  RailwayRouteResult,
} from "./types.js";

/**
 * 通常Nodeは文字列、
 * 探索用の仮想NodeはSymbolで表現する。
 *
 * これにより通常NodeとのID衝突を防止する。
 */
type RoutingVertexId = string | symbol;

interface RoutingEdge {
  to: RoutingVertexId;

  traversal: RailwayTraversal;
}

type RoutingGraph = Map<
  RoutingVertexId,
  RoutingEdge[]
>;

interface RoutingSplitPoint {
  vertexId: RoutingVertexId;
  offsetM: number;
}

interface RoutingWaypoint {
  anchor: RailwayAnchor;
  vertexId: RoutingVertexId;
}

interface RoutingNetwork {
  graph: RoutingGraph;
  waypoints: RoutingWaypoint[];
}

interface PreviousVertex {
  vertexId: RoutingVertexId;
  traversal: RailwayTraversal;
}

/**
 * 2つの探索用Nodeを双方向に接続する。
 */
function connectVertices(
  graph: RoutingGraph,
  segmentId: SegmentId,
  from: RoutingSplitPoint,
  to: RoutingSplitPoint,
): void {
  const distanceM = to.offsetM - from.offsetM;

  if (distanceM <= 0) {
    throw new Error(
      `Invalid routing edge: ${segmentId}`,
    );
  }

  graph.get(from.vertexId)!.push({
    to: to.vertexId,

    traversal: {
      segmentId,
      fromOffsetM: from.offsetM,
      toOffsetM: to.offsetM,
      distanceM,
    },
  });

  graph.get(to.vertexId)!.push({
    to: from.vertexId,

    traversal: {
      segmentId,
      fromOffsetM: to.offsetM,
      toOffsetM: from.offsetM,
      distanceM,
    },
  });
}

/**
 * 指定されたAnchorを仮想Nodeとして含む
 * 経路探索専用ネットワークを構築する。
 *
 * 元のRailwayNetworkには変更を加えない。
 */
function buildRoutingNetwork(
  index: RailwayNetworkIndex,
  anchors: readonly RailwayAnchor[],
): RoutingNetwork {
  const graph: RoutingGraph = new Map();

  const splitPoints = new Map<
    SegmentId,
    Map<number, RoutingVertexId>
  >();

  const waypoints: RoutingWaypoint[] = [];

  // 通常Nodeを登録する。

  for (const nodeId of index.nodes.keys()) {
    graph.set(nodeId, []);
  }

  // 各Anchorに対応する探索用Nodeを登録する。

  for (const rawAnchor of anchors) {
    const anchor = normalizeAnchor(
      index,
      rawAnchor,
    );

    if (anchor.type === "node") {
      waypoints.push({
        anchor,
        vertexId: anchor.nodeId,
      });

      continue;
    }

    let points = splitPoints.get(
      anchor.segmentId,
    );

    if (!points) {
      points = new Map();

      splitPoints.set(
        anchor.segmentId,
        points,
      );
    }

    let vertexId = points.get(
      anchor.offsetM,
    );

    /**
     * 同一Segmentの同一位置であれば、
     * 同じ仮想Nodeを利用する。
     */
    if (vertexId === undefined) {
      vertexId = Symbol(
        `${anchor.segmentId}:${anchor.offsetM}`,
      );

      points.set(anchor.offsetM, vertexId);

      graph.set(vertexId, []);
    }

    waypoints.push({
      anchor,
      vertexId,
    });
  }

  // Segmentを探索用Edgeに変換する。

  for (const [
    segmentId,
    indexed,
  ] of index.segments) {
    const { segment, geometry } = indexed;

    const points: RoutingSplitPoint[] = [
      {
        vertexId: segment.startNodeId,
        offsetM: 0,
      },
      {
        vertexId: segment.endNodeId,
        offsetM: geometry.lengthM,
      },
    ];

    const interiorPoints = splitPoints.get(
      segmentId,
    );

    if (interiorPoints) {
      for (const [
        offsetM,
        vertexId,
      ] of interiorPoints) {
        points.push({
          vertexId,
          offsetM,
        });
      }
    }

    points.sort(
      (a, b) => a.offsetM - b.offsetM,
    );

    for (let i = 1; i < points.length; i++) {
      connectVertices(
        graph,
        segmentId,
        points[i - 1],
        points[i],
      );
    }
  }

  return {
    graph,
    waypoints,
  };
}

/**
 * ダイクストラ法による最短経路探索。
 *
 * 到達不能の場合はnull。
 */
function findShortestPath(
  graph: RoutingGraph,
  start: RoutingVertexId,
  end: RoutingVertexId,
): RailwayTraversal[] | null {
  if (start === end) {
    return [];
  }

  const distances = new Map<
    RoutingVertexId,
    number
  >();

  const previous = new Map<
    RoutingVertexId,
    PreviousVertex
  >();

  const queue = new MinHeap<
    RoutingVertexId
  >();

  distances.set(start, 0);

  queue.push(start, 0);

  while (queue.size > 0) {
    const entry = queue.pop()!;

    const current = entry.value;
    const currentDistance = entry.priority;

    // 更新前の古いキュー要素を無視する。

    if (
      currentDistance !== distances.get(current)
    ) {
      continue;
    }

    if (current === end) {
      break;
    }

    const edges = graph.get(current) ?? [];

    for (const edge of edges) {
      const nextDistance =
        currentDistance +
        edge.traversal.distanceM;

      const knownDistance =
        distances.get(edge.to) ?? Infinity;

      if (nextDistance >= knownDistance) {
        continue;
      }

      distances.set(
        edge.to,
        nextDistance,
      );

      previous.set(edge.to, {
        vertexId: current,
        traversal: edge.traversal,
      });

      queue.push(
        edge.to,
        nextDistance,
      );
    }
  }

  if (!distances.has(end)) {
    return null;
  }

  // 終点から起点に向かって経路を復元する。

  const traversals: RailwayTraversal[] = [];

  let current = end;

  while (current !== start) {
    const entry = previous.get(current);

    if (!entry) {
      throw new Error(
        "Failed to reconstruct railway route.",
      );
    }

    traversals.push(entry.traversal);

    current = entry.vertexId;
  }

  return traversals.reverse();
}

/**
 * 座標列を連結する。
 *
 * 接続点の重複を取り除く。
 */
function appendCoordinates(
  target: Coordinate[],
  source: readonly Coordinate[],
): void {
  const startIndex =
    target.length === 0 ? 0 : 1;

  for (
    let i = startIndex;
    i < source.length;
    i++
  ) {
    target.push([...source[i]]);
  }
}

/**
 * 探索結果から描画用の座標列を生成する。
 */
function buildRouteCoordinates(
  index: RailwayNetworkIndex,
  traversals: readonly RailwayTraversal[],
  start: RailwayAnchor,
): Coordinate[] {
  if (traversals.length === 0) {
    return [anchorCoordinate(index, start)];
  }

  const coordinates: Coordinate[] = [];

  for (const traversal of traversals) {
    const indexed = index.segments.get(
      traversal.segmentId,
    )!;

    const section = sliceGeometry(
      indexed.geometry,
      traversal.fromOffsetM,
      traversal.toOffsetM,
    );

    appendCoordinates(
      coordinates,
      section,
    );
  }

  return coordinates;
}

/**
 * 1区間分の経路探索。
 */
function findRouteLeg(
  index: RailwayNetworkIndex,
  graph: RoutingGraph,
  from: RoutingWaypoint,
  to: RoutingWaypoint,
): RailwayRouteLeg | null {
  const traversals = findShortestPath(
    graph,
    from.vertexId,
    to.vertexId,
  );

  if (traversals === null) {
    return null;
  }

  const distanceM = traversals.reduce(
    (sum, traversal) =>
      sum + traversal.distanceM,
    0,
  );

  return {
    from: from.anchor,
    to: to.anchor,

    distanceM,
    traversals,

    coordinates: buildRouteCoordinates(
      index,
      traversals,
      from.anchor,
    ),
  };
}

/**
 * 指定された地点を順番に経由する
 * 経路を探索する。
 *
 * anchors:
 *   [起点, 中間地点1, ..., 終点]
 *
 * 到達不能な区間があれば全体をnullとする。
 */
export function findRoute(
  index: RailwayNetworkIndex,
  anchors: readonly RailwayAnchor[],
): RailwayRouteResult | null {
  if (anchors.length < 2) {
    throw new Error(
      "A route requires at least two anchors.",
    );
  }

  const { graph, waypoints } =
    buildRoutingNetwork(index, anchors);

  const legs: RailwayRouteLeg[] = [];

  const traversals: RailwayTraversal[] = [];
  const coordinates: Coordinate[] = [];

  let distanceM = 0;

  for (
    let i = 1;
    i < waypoints.length;
    i++
  ) {
    const leg = findRouteLeg(
      index,
      graph,
      waypoints[i - 1],
      waypoints[i],
    );

    if (!leg) {
      return null;
    }

    legs.push(leg);

    distanceM += leg.distanceM;

    for (const traversal of leg.traversals) {
      traversals.push(traversal);
    }

    appendCoordinates(
      coordinates,
      leg.coordinates,
    );
  }

  return {
    distanceM,
    traversals,
    coordinates,
    legs,
  };
}

/**
 * 駅を指定して経路を探索する。
 *
 * 既設駅・計画駅・仮設置駅を区別しない。
 */
export function findStationRoute(
  index: RailwayNetworkIndex,
  stations: readonly RailwayStation[],
): RailwayRouteResult | null {
  return findRoute(
    index,
    stations.map((station) => station.anchor),
  );
}