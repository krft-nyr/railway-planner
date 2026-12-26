import test from "node:test";
import assert from "node:assert/strict";

import {
  buildNetwork,
} from "../src/domain/railway/network.js";

import {
  snapToNetwork,
} from "../src/domain/railway/anchor.js";

import {
  getLineStations,
  getStationAdjacencies,
} from "../src/domain/railway/adjacency.js";

import type {
  RailwayNetwork,
  RailwayStation,
} from "../src/domain/railway/types.js";

const network: RailwayNetwork = {
  nodes: [
    { id: "a", coordinate: [142, 47] },
    { id: "b", coordinate: [142, 47.1] },
    { id: "c", coordinate: [142, 47.2] },
    { id: "d", coordinate: [142.1, 47.1] },
  ],

  segments: [
    {
      id: "ab",
      startNodeId: "a",
      endNodeId: "b",
      coordinates: [
        [142, 47],
        [142, 47.1],
      ],
      status: "active",
      source: { type: "custom" },
    },
    {
      id: "bc",
      startNodeId: "b",
      endNodeId: "c",
      coordinates: [
        [142, 47.1],
        [142, 47.2],
      ],
      status: "active",
      source: { type: "custom" },
    },
    {
      id: "bd",
      startNodeId: "b",
      endNodeId: "d",
      coordinates: [
        [142, 47.1],
        [142.1, 47.1],
      ],
      status: "planned",
      source: { type: "custom" },
    },
  ],

  lines: [
    {
      id: "main",
      name: "本線",
      segments: [
        { segmentId: "ab", reversed: false },
        { segmentId: "bc", reversed: false },
      ],
    },
    {
      id: "branch",
      name: "支線",
      segments: [
        { segmentId: "bd", reversed: false },
      ],
    },
  ],
};

const stations: RailwayStation[] = [
  {
    id: "A",
    name: "A駅",
    anchor: { type: "node", nodeId: "a" },
    placement: "existing",
  },
  {
    id: "B",
    name: "B駅",
    anchor: { type: "node", nodeId: "b" },
    placement: "existing",
  },
  {
    id: "C",
    name: "C駅",
    anchor: { type: "node", nodeId: "c" },
    placement: "existing",
  },
  {
    id: "D",
    name: "D駅",
    anchor: { type: "node", nodeId: "d" },
    placement: "planned",
  },
];

const index = buildNetwork(network);

test("ネットワークの構築", () => {
  assert.equal(index.nodes.size, 4);
  assert.equal(index.segments.size, 3);
  assert.equal(index.lines.size, 2);
});

test("分岐点の接続関係", () => {
  assert.equal(
    index.connections.get("b")?.length,
    3,
  );
});

test("路線上の駅順序", () => {
  const result = getLineStations(
    index,
    "main",
    stations,
  );

  assert.deepEqual(
    result.map((entry) => entry.station.id),
    ["A", "B", "C"],
  );
});

test("分岐駅の隣接駅表示", () => {
  const pages = getStationAdjacencies(
    index,
    "B",
    stations,
  );

  assert.equal(pages.length, 2);

  assert.equal(
    pages[0].previous?.station.id,
    "A",
  );

  assert.equal(
    pages[0].next?.station.id,
    "C",
  );

  assert.equal(pages[1].previous, null);

  assert.equal(
    pages[1].next?.station.id,
    "D",
  );
});

test("終端駅の隣接駅", () => {
  const pages = getStationAdjacencies(
    index,
    "A",
    stations,
  );

  assert.equal(pages.length, 1);
  assert.equal(pages[0].previous, null);

  assert.equal(
    pages[0].next?.station.id,
    "B",
  );
});

test("線路へのスナップ", () => {
  const result = snapToNetwork(
    index,
    [142, 47.05],
  );

  assert.ok(result);
  assert.equal(result.segmentId, "ab");
  assert.equal(result.anchor.type, "segment");

  assert.ok(result.distanceM < 1);
});

test("スナップ範囲外の座標", () => {
  const result = snapToNetwork(
    index,
    [140, 45],
  );

  assert.equal(result, null);
});

test("連続する仮設置駅の隣接駅間距離", () => {
  const extendedStations: RailwayStation[] = [
    ...stations,
    {
      id: "X",
      name: "仮設置X",
      placement: "draft",
      anchor: {
        type: "segment",
        segmentId: "ab",
        offsetM: 3000,
      },
    },
    {
      id: "Y",
      name: "仮設置Y",
      placement: "draft",
      anchor: {
        type: "segment",
        segmentId: "ab",
        offsetM: 5000,
      },
    },
    {
      id: "Z",
      name: "仮設置Z",
      placement: "draft",
      anchor: {
        type: "segment",
        segmentId: "ab",
        offsetM: 8000,
      },
    },
  ];

  const pages = getStationAdjacencies(
    index,
    "Y",
    extendedStations,
  );

  assert.equal(pages.length, 1);

  assert.equal(
    pages[0].previous?.station.id,
    "X",
  );

  assert.equal(
    pages[0].next?.station.id,
    "Z",
  );

  assert.equal(
    pages[0].previous?.distanceM,
    2000,
  );

  assert.equal(
    pages[0].next?.distanceM,
    3000,
  );
});

test("重複する路線の隣接駅表示を統合する", () => {
  const extendedIndex = buildNetwork({
    ...network,

    lines: [
      ...network.lines,
      {
        id: "reverse",
        name: "逆方向の本線",
        segments: [
          { segmentId: "bc", reversed: true },
          { segmentId: "ab", reversed: true },
        ],
      },
    ],
  });

  const pages = getStationAdjacencies(
    extendedIndex,
    "B",
    stations,
  );

  assert.equal(pages.length, 2);

  assert.deepEqual(
    pages[0].lineIds,
    ["main", "reverse"],
  );
});