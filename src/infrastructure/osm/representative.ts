import { distance } from "@turf/turf";

import {
  MinHeap,
} from "../../domain/railway/minHeap.js";

import {
  getRailwayStatus,
  isServiceTrack,
  shouldIncludeWay,
} from "./classify.js";

import type {
  OsmDataset,
  OsmLineConfig,
  OsmWay,
  PhysicalEdge,
  RepresentativeLine,
  OsmImportDiagnostic,
} from "./types.js";

type PhysicalGraph = Map<number, PhysicalEdge[]>;

/**
 * 補助線路を利用するときの探索コスト倍率。
 *
 * 実際の距離には影響させない。
 */
const SERVICE_TRACK_COST = 5;

export function buildPhysicalGraph(
  ways: readonly OsmWay[],
): PhysicalGraph {
  const graph: PhysicalGraph = new Map();

  function addEdge(edge: PhysicalEdge): void {
    let edges = graph.get(edge.from.id);

    if (!edges) {
      edges = [];

      graph.set(edge.from.id, edges);
    }

    edges.push(edge);
  }

  for (const way of ways) {
    const status = getRailwayStatus(way);

    if (!status) {
      continue;
    }

    const multiplier = isServiceTrack(way)
      ? SERVICE_TRACK_COST
      : 1;

    for (let i = 1; i < way.nodes.length; i++) {
      const from = way.nodes[i - 1];
      const to = way.nodes[i];

      if (from.id === to.id) {
        continue;
      }

      const distanceM = distance(
        from.coordinate,
        to.coordinate,
        { units: "meters" },
      );

      const edge: PhysicalEdge = {
        wayId: way.id,

        from,
        to,

        status,

        distanceM,

        cost: distanceM * multiplier,
      };

      addEdge(edge);

      addEdge({
        ...edge,
        from: to,
        to: from,
      });
    }
  }

  return graph;
}

/**
 * 物理グラフの連結成分を取得する。
 */
function getComponents(
  graph: PhysicalGraph,
): number[][] {
  const visited = new Set<number>();
  const components: number[][] = [];

  for (const nodeId of graph.keys()) {
    if (visited.has(nodeId)) {
      continue;
    }

    const stack = [nodeId];
    const component: number[] = [];

    visited.add(nodeId);

    while (stack.length > 0) {
      const current = stack.pop()!;

      component.push(current);

      for (const edge of graph.get(current) ?? []) {
        const next = edge.to.id;

        if (visited.has(next)) {
          continue;
        }

        visited.add(next);
        stack.push(next);
      }
    }

    components.push(component);
  }

  return components.sort(
    (a, b) => b.length - a.length,
  );
}

/**
 * 物理グラフ上で接続先が1つのみのNodeを取得。
 */
function getTerminalNodes(
  graph: PhysicalGraph,
): number[] {
  const terminalNodes: number[] = [];

  for (const [nodeId, edges] of graph) {
    const neighbors = new Set(
      edges.map((edge) => edge.to.id),
    );

    if (neighbors.size === 1) {
      terminalNodes.push(nodeId);
    }
  }

  return terminalNodes.sort(
    (a, b) => a - b,
  );
}

function findPhysicalPath(
  graph: PhysicalGraph,
  start: number,
  end: number,
): PhysicalEdge[] | null {
  if (!graph.has(start) || !graph.has(end)) {
    return null;
  }

  if (start === end) {
    return [];
  }

  const costs = new Map<number, number>();
  const previous = new Map<number, PhysicalEdge>();

  const queue = new MinHeap<number>();

  costs.set(start, 0);

  queue.push(start, 0);

  while (queue.size > 0) {
    const entry = queue.pop()!;

    const current = entry.value;

    if (entry.priority !== costs.get(current)) {
      continue;
    }

    if (current === end) {
      break;
    }

    for (const edge of graph.get(current) ?? []) {
      const next = edge.to.id;

      const nextCost =
        entry.priority + edge.cost;

      if (
        nextCost >= (costs.get(next) ?? Infinity)
      ) {
        continue;
      }

      costs.set(next, nextCost);

      previous.set(next, edge);

      queue.push(next, nextCost);
    }
  }

  if (!costs.has(end)) {
    return null;
  }

  const edges: PhysicalEdge[] = [];

  let current = end;

  while (current !== start) {
    const edge = previous.get(current);

    if (!edge) {
      throw new Error(
        "Unable to reconstruct physical path.",
      );
    }

    edges.push(edge);

    current = edge.from.id;
  }

  return edges.reverse();
}

/**
 * Relationから単一の代表線形を抽出する。
 */
export function extractRepresentativeLine(
  dataset: OsmDataset,
  config: OsmLineConfig,
  diagnostics: OsmImportDiagnostic[],
): RepresentativeLine | null {
  const relation = dataset.relations.find(
    (entry) => entry.id === config.relationId,
  );

  function error(
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ): null {
    diagnostics.push({
      level: "error",
      code,
      message,
      lineId: config.id,
      details,
    });

    return null;
  }

  if (!relation) {
    return error(
      "RELATION_NOT_FOUND",
      `Relation ${config.relationId} not found.`,
    );
  }

  const candidateIds = new Set([
    ...relation.wayIds,
    ...(config.includeWayIds ?? []),
  ]);

  const excludedIds = new Set(
    config.excludeWayIds ?? [],
  );

  const allowedServiceIds = new Set(
    config.allowServiceWayIds ?? [],
  );

  const ways = dataset.ways.filter(
    (way) =>
      candidateIds.has(way.id) &&
      shouldIncludeWay(
        way,
        excludedIds,
        allowedServiceIds,
      ),
  );

  const graph = buildPhysicalGraph(ways);

  if (graph.size === 0) {
    return error(
      "EMPTY_PHYSICAL_GRAPH",
      "No usable railway ways.",
    );
  }

  const components = getComponents(graph);

  const terminals = getTerminalNodes(graph);

  diagnostics.push({
    level: components.length > 1
      ? "warning"
      : "info",

    code: "PHYSICAL_GRAPH_SUMMARY",

    message: "Physical graph constructed.",

    lineId: config.id,

    details: {
      relationWayCount: relation.wayIds.length,

      usableWayCount: ways.length,

      nodeCount: graph.size,

      componentSizes: components.map(
        (component) => component.length,
      ),

      terminalNodes: terminals.map(
        (nodeId) => ({
          nodeId,
          coordinate:
            graph.get(nodeId)![0].from.coordinate,
        }),
      ),
    },
  });

  let start = config.startNodeId;
  let end = config.endNodeId;

  // 起終点が両方未指定なら自動推定する。

  if (start === undefined && end === undefined) {
    if (
      components.length !== 1 ||
      terminals.length !== 2
    ) {
      return error(
        "AMBIGUOUS_TERMINALS",

        "Specify startNodeId and endNodeId.",

        {
          componentCount: components.length,
          terminalNodeIds: terminals,
        },
      );
    }

    [start, end] = terminals;
  }

  if (start === undefined || end === undefined) {
    return error(
      "INCOMPLETE_TERMINALS",
      "Both startNodeId and endNodeId are required.",
    );
  }

  if (start === end) {
    return error(
      "IDENTICAL_TERMINALS",
      "Start and end nodes must be different.",
    );
  }

  const waypoints = [
    start,
    ...(config.viaNodeIds ?? []),
    end,
  ];

  const edges: PhysicalEdge[] = [];

  for (let i = 1; i < waypoints.length; i++) {
    const leg = findPhysicalPath(
      graph,
      waypoints[i - 1],
      waypoints[i],
    );

    if (leg === null) {
      return error(
        "PHYSICAL_PATH_NOT_FOUND",

        "Unable to connect physical nodes.",

        {
          from: waypoints[i - 1],
          to: waypoints[i],
        },
      );
    }

    for (const edge of leg) {
      edges.push(edge);
    }
  }

  if (edges.length === 0) {
    return error(
      "EMPTY_REPRESENTATIVE_PATH",
      "Representative path is empty.",
    );
  }

  const nodeIds = [
    edges[0].from.id,

    ...edges.map((edge) => edge.to.id),
  ];

  // L-1のLineは同一Nodeを繰り返せないため、
  // 折返しや環状経路は拒否する。

  if (new Set(nodeIds).size !== nodeIds.length) {
    return error(
      "REPEATED_NODE",

      "Representative path contains repeated nodes.",
    );
  }

  const usedWayIds = new Set(
    edges.map((edge) => edge.wayId),
  );

  const unusedWayIds = ways
    .map((way) => way.id)
    .filter((id) => !usedWayIds.has(id));

  diagnostics.push({
    level: "info",

    code: "REPRESENTATIVE_PATH",

    message: "Representative path extracted.",

    lineId: config.id,

    details: {
      startNodeId: start,
      endNodeId: end,

      distanceM: edges.reduce(
        (sum, edge) => sum + edge.distanceM,
        0,
      ),

      usedWayIds: [...usedWayIds],

      unusedWayIds,

      usedServiceWayIds: ways
        .filter(
          (way) =>
            usedWayIds.has(way.id) &&
            isServiceTrack(way),
        )
        .map((way) => way.id),
    },
  });

  return {
    id: config.id,

    name:
      config.name ??
      relation.tags["name:ja"] ??
      relation.tags.name ??
      config.id,

    relationId: relation.id,

    nodeIds,

    edges,
  };
}