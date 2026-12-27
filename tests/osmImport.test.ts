import test from "node:test";
import assert from "node:assert/strict";

import {
  importOsm,
} from "../src/infrastructure/osm/importer.js";

import {
  buildNetwork,
} from "../src/domain/railway/network.js";

import {
  findRoute,
} from "../src/domain/railway/routing.js";

import type {
  Coordinate,
} from "../src/domain/railway/types.js";

import type {
  OsmDataset,
  OsmImportConfig,
  OsmNode,
} from "../src/infrastructure/osm/types.js";

function node(
  id: number,
  coordinate: Coordinate,
): OsmNode {
  return {
    id,
    coordinate,
  };
}

function createDataset(): OsmDataset {
  const a = node(1, [0, 0]);
  const b = node(2, [0.1, 0]);
  const c = node(3, [0.2, 0]);
  const d = node(4, [0.1, 0.1]);
  const siding = node(5, [0.05, -0.01]);

  return {
    relations: [
      {
        id: 1001,
        tags: { name: "本線" },
        wayIds: [101, 102, 104],
        nodeIds: [],
        childRelationIds: [],
      },
      {
        id: 1002,
        tags: { name: "支線" },
        wayIds: [101, 103],
        nodeIds: [],
        childRelationIds: [],
      },
    ],

    ways: [
      {
        id: 101,
        tags: { railway: "rail" },
        nodes: [a, b],
      },
      {
        id: 102,
        tags: { railway: "rail" },
        nodes: [b, c],
      },
      {
        id: 103,
        tags: { railway: "rail" },
        nodes: [b, d],
      },
      {
        id: 104,

        tags: {
          railway: "rail",
          service: "siding",
        },

        nodes: [a, siding, b],
      },
    ],

    stations: [
      {
        id: 2001,
        coordinate: [0.05, 0],

        tags: {
          railway: "station",
          name: "Station A",
          "old_name:ja": "甲駅",
        },
      },
      {
        id: 2002,
        coordinate: [0.15, 0],

        tags: {
          railway: "halt",
          name: "乙駅",
        },
      },
    ],

    missingRelationIds: [],
    missingWayIds: [],
    invalidWayIds: [],
  };
}

function createConfig(): OsmImportConfig {
  return {
    lines: [
      {
        id: "main",
        relationId: 1001,
        startNodeId: 1,
        endNodeId: 3,
      },
      {
        id: "branch",
        relationId: 1002,
        startNodeId: 1,
        endNodeId: 4,
      },
    ],

    stationMaxDistanceM: 200,
    stationAmbiguityM: 10,
  };
}

test("OSMから論理ネットワークを生成する", () => {
  const result = importOsm(
    createDataset(),
    createConfig(),
  );

  const index = buildNetwork(
    result.state.network,
  );

  assert.equal(index.nodes.size, 4);
  assert.equal(index.segments.size, 3);
  assert.equal(index.lines.size, 2);

  assert.equal(
    result.diagnostics.some(
      (entry) => entry.level === "error",
    ),

    false,
  );
});

test("側線を代表線形から除外する", () => {
  const result = importOsm(
    createDataset(),
    createConfig(),
  );

  for (const segment of result.state.network.segments) {
    if (segment.source.type !== "osm") {
      continue;
    }

    assert.equal(
      segment.source.wayIds.includes(104),
      false,
    );
  }
});

test("複数路線が同じSegmentを共用する", () => {
  const result = importOsm(
    createDataset(),
    createConfig(),
  );

  const main = result.state.network.lines.find(
    (line) => line.id === "main",
  );

  const branch = result.state.network.lines.find(
    (line) => line.id === "branch",
  );

  assert.ok(main);
  assert.ok(branch);

  assert.equal(
    main.segments[0].segmentId,
    branch.segments[0].segmentId,
  );

  const shared = result.state.network.segments.find(
    (segment) =>
      segment.id === main.segments[0].segmentId,
  );

  assert.ok(shared);

  if (shared.source.type === "osm") {
    assert.deepEqual(
      shared.source.relationIds,
      [1001, 1002],
    );
  }
});

test("駅を論理ネットワーク上に配置する", () => {
  const result = importOsm(
    createDataset(),
    createConfig(),
  );

  assert.equal(
    result.state.stations.length,
    2,
  );

  assert.equal(
    result.state.stations[0].name,
    "甲駅",
  );

  assert.equal(
    result.state.stations[0].anchor.type,
    "segment",
  );
});

test("駅名の重複を排除する", () => {
  const dataset = createDataset();

  dataset.stations.push({
    id: 2003,

    coordinate: [0.05, 0],

    tags: {
      railway: "halt",
      name: "甲駅",
    },
  });

  const result = importOsm(
    dataset,
    createConfig(),
  );

  assert.equal(
    result.state.stations.length,
    2,
  );

  assert.ok(
    result.diagnostics.some(
      (entry) =>
        entry.code === "DUPLICATE_STATION",
    ),
  );
});

test("起終点を自動判定する", () => {
  const config = createConfig();

  delete config.lines[0].startNodeId;
  delete config.lines[0].endNodeId;

  const result = importOsm(
    createDataset(),
    config,
  );

  assert.equal(
    result.state.network.lines.length,
    2,
  );
});

test("途切れたネットワークを自動接続しない", () => {
  const dataset = createDataset();

  dataset.ways = dataset.ways.filter(
    (way) => way.id !== 102,
  );

  const result = importOsm(
    dataset,
    createConfig(),
  );

  assert.ok(
    result.diagnostics.some(
      (entry) =>
        entry.code === "PHYSICAL_PATH_NOT_FOUND",
    ),
  );

  assert.equal(
    result.state.network.lines.some(
      (line) => line.id === "main",
    ),

    false,
  );
});

test("廃線の境界でSegmentを分割する", () => {
  const dataset = createDataset();

  dataset.ways.find(
    (way) => way.id === 102,
  )!.tags.railway = "abandoned";

  const result = importOsm(
    dataset,
    createConfig(),
  );

  assert.ok(
    result.state.network.segments.some(
      (segment) =>
        segment.status === "abandoned",
    ),
  );
});

test("変換したネットワークをL-2で探索する", () => {
  const result = importOsm(
    createDataset(),
    createConfig(),
  );

  const index = buildNetwork(
    result.state.network,
  );

  const route = findRoute(index, [
    {
      type: "node",
      nodeId: "osm-node:3",
    },
    {
      type: "node",
      nodeId: "osm-node:4",
    },
  ]);

  assert.ok(route);

  assert.equal(
    route.traversals.length,
    2,
  );

  assert.ok(route.distanceM > 0);
});