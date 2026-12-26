import test from "node:test";
import assert from "node:assert/strict";

import {
  buildNetwork,
} from "../src/domain/railway/network.js";

import {
  findRoute,
  findStationRoute,
} from "../src/domain/railway/routing.js";

import {
  anchorCoordinate,
} from "../src/domain/railway/anchor.js";

import type {
  Coordinate,
  RailwayNetwork,
  RailwayAnchor,
  RailwayStation,
} from "../src/domain/railway/types.js";

const network: RailwayNetwork = {
  nodes: [
    { id: "a", coordinate: [0, 0] },
    { id: "b", coordinate: [0.1, 0] },
    { id: "c", coordinate: [0.2, 0] },
    { id: "d", coordinate: [0.1, 0.1] },

    // 本線と交差する非接続路線。
    { id: "x", coordinate: [0.05, -0.1] },
    { id: "y", coordinate: [0.05, 0.1] },
  ],

  segments: [
    {
      id: "ab",
      startNodeId: "a",
      endNodeId: "b",
      coordinates: [
        [0, 0],
        [0.1, 0],
      ],
      status: "active",
      source: { type: "custom" },
    },
    {
      id: "bc",
      startNodeId: "b",
      endNodeId: "c",
      coordinates: [
        [0.1, 0],
        [0.2, 0],
      ],
      status: "active",
      source: { type: "custom" },
    },
    {
      id: "bd",
      startNodeId: "b",
      endNodeId: "d",
      coordinates: [
        [0.1, 0],
        [0.1, 0.1],
      ],
      status: "planned",
      source: { type: "custom" },
    },
    {
      id: "ac-detour",
      startNodeId: "a",
      endNodeId: "c",
      coordinates: [
        [0, 0],
        [0.1, -0.2],
        [0.2, 0],
      ],
      status: "active",
      source: { type: "custom" },
    },
    {
      id: "xy",
      startNodeId: "x",
      endNodeId: "y",
      coordinates: [
        [0.05, -0.1],
        [0.05, 0.1],
      ],
      status: "active",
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
    {
      id: "detour",
      name: "迂回線",
      segments: [
        {
          segmentId: "ac-detour",
          reversed: false,
        },
      ],
    },
    {
      id: "isolated",
      name: "非接続路線",
      segments: [
        { segmentId: "xy", reversed: false },
      ],
    },
  ],
};

const index = buildNetwork(network);

const node = (nodeId: string): RailwayAnchor => ({
  type: "node",
  nodeId,
});

const segment = (
  segmentId: string,
  offsetM: number,
): RailwayAnchor => ({
  type: "segment",
  segmentId,
  offsetM,
});

const lengthOf = (segmentId: string): number =>
  index.segments.get(segmentId)!.geometry.lengthM;

function assertDistance(
  actual: number,
  expected: number,
): void {
  assert.ok(
    Math.abs(actual - expected) < 0.001,
    `Expected ${expected}m, got ${actual}m`,
  );
}

function assertCoordinate(
  actual: Coordinate,
  expected: Coordinate,
): void {
  assert.ok(
    Math.abs(actual[0] - expected[0]) < 1e-8,
  );

  assert.ok(
    Math.abs(actual[1] - expected[1]) < 1e-8,
  );
}

test("Node間の最短経路を探索する", () => {
  const route = findRoute(index, [
    node("a"),
    node("c"),
  ]);

  assert.ok(route);

  // 長い迂回線ではなく本線を使う。
  assert.deepEqual(
    route.traversals.map(
      (entry) => entry.segmentId,
    ),
    ["ab", "bc"],
  );

  assertDistance(
    route.distanceM,
    lengthOf("ab") + lengthOf("bc"),
  );

  assert.equal(route.legs.length, 1);

  // 接続点の座標は重複しない。
  assert.deepEqual(
    route.coordinates,
    [
      [0, 0],
      [0.1, 0],
      [0.2, 0],
    ],
  );
});

test("分岐路線への経路探索", () => {
  const route = findRoute(index, [
    node("a"),
    node("d"),
  ]);

  assert.ok(route);

  assert.deepEqual(
    route.traversals.map(
      (entry) => entry.segmentId,
    ),
    ["ab", "bd"],
  );

  assertDistance(
    route.distanceM,
    lengthOf("ab") + lengthOf("bd"),
  );
});

test("逆方向の経路探索", () => {
  const route = findRoute(index, [
    node("c"),
    node("a"),
  ]);

  assert.ok(route);

  assert.deepEqual(
    route.traversals.map(
      (entry) => entry.segmentId,
    ),
    ["bc", "ab"],
  );

  assert.ok(
    route.traversals.every(
      (entry) =>
        entry.fromOffsetM > entry.toOffsetM,
    ),
  );

  assert.deepEqual(
    route.coordinates,
    [
      [0.2, 0],
      [0.1, 0],
      [0, 0],
    ],
  );
});

test("同一Segment内の経路探索", () => {
  const route = findRoute(index, [
    segment("ab", 3000),
    segment("ab", 8000),
  ]);

  assert.ok(route);

  assertDistance(route.distanceM, 5000);

  assert.equal(
    route.traversals.length,
    1,
  );

  assert.deepEqual(
    route.traversals[0],
    {
      segmentId: "ab",
      fromOffsetM: 3000,
      toOffsetM: 8000,
      distanceM: 5000,
    },
  );
});

test("同一Segment内の逆方向探索", () => {
  const route = findRoute(index, [
    segment("ab", 8000),
    segment("ab", 3000),
  ]);

  assert.ok(route);

  assertDistance(route.distanceM, 5000);

  assert.equal(
    route.traversals[0].fromOffsetM,
    8000,
  );

  assert.equal(
    route.traversals[0].toOffsetM,
    3000,
  );
});

test("異なるSegmentの途中にある駅間の探索", () => {
  const start = segment("ab", 3000);
  const end = segment("bc", 4000);

  const route = findRoute(index, [
    start,
    end,
  ]);

  assert.ok(route);

  assertDistance(
    route.distanceM,
    lengthOf("ab") - 3000 + 4000,
  );

  assert.deepEqual(
    route.traversals.map(
      (entry) => entry.segmentId,
    ),
    ["ab", "bc"],
  );

  assertCoordinate(
    route.coordinates[0],
    anchorCoordinate(index, start),
  );

  assertCoordinate(
    route.coordinates.at(-1)!,
    anchorCoordinate(index, end),
  );
});

test("Segmentの端点をNodeと同一視する", () => {
  const route = findRoute(index, [
    segment("ab", lengthOf("ab")),
    node("b"),
  ]);

  assert.ok(route);

  assert.equal(route.distanceM, 0);

  assert.equal(
    route.traversals.length,
    0,
  );
});

test("同一位置間の経路探索", () => {
  const route = findRoute(index, [
    segment("ab", 3000),
    segment("ab", 3000),
  ]);

  assert.ok(route);

  assert.equal(route.distanceM, 0);

  assert.equal(
    route.coordinates.length,
    1,
  );
});

test("複数の中間地点を順に経由する", () => {
  const route = findRoute(index, [
    node("a"),
    node("b"),
    node("c"),
    node("b"),
  ]);

  assert.ok(route);

  assert.equal(route.legs.length, 3);

  assertDistance(
    route.distanceM,
    lengthOf("ab") + lengthOf("bc") * 2,
  );

  assert.deepEqual(
    route.traversals.map(
      (entry) => entry.segmentId,
    ),
    ["ab", "bc", "bc"],
  );
});

test("線路途中にある複数の中間地点", () => {
  const route = findRoute(index, [
    segment("ab", 1000),
    segment("ab", 4000),
    segment("ab", 8000),
  ]);

  assert.ok(route);

  assert.equal(route.legs.length, 2);

  assertDistance(
    route.legs[0].distanceM,
    3000,
  );

  assertDistance(
    route.legs[1].distanceM,
    4000,
  );

  assertDistance(
    route.distanceM,
    7000,
  );
});

test("線形上で交差しても接続しない", () => {
  const route = findRoute(index, [
    node("a"),
    node("x"),
  ]);

  assert.equal(route, null);
});

test("途中に到達不能な地点がある場合", () => {
  const route = findRoute(index, [
    node("a"),
    node("b"),
    node("x"),
  ]);

  assert.equal(route, null);
});

test("不正なAnchorを拒否する", () => {
  assert.throws(() => {
    findRoute(index, [
      segment("ab", -100),
      node("c"),
    ]);
  });
});

test("既設駅と仮設置駅の経路探索", () => {
  const stations: RailwayStation[] = [
    {
      id: "A",
      name: "A駅",
      anchor: node("a"),
      placement: "existing",
    },
    {
      id: "B",
      name: "仮設置B駅",
      anchor: segment("ab", 3000),
      placement: "draft",
    },
  ];

  const route = findStationRoute(
    index,
    stations,
  );

  assert.ok(route);

  assertDistance(
    route.distanceM,
    3000,
  );
});

test("経路探索で元のネットワークを変更しない", () => {
  const before = JSON.stringify(network);

  findRoute(index, [
    segment("ab", 3000),
    segment("bc", 4000),
  ]);

  assert.equal(
    JSON.stringify(network),
    before,
  );

  assert.equal(index.nodes.size, 6);
  assert.equal(index.segments.size, 5);
});