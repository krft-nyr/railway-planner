import test from "node:test";
import assert from "node:assert/strict";

import {
  splitSegment,
} from "../src/domain/railway/editing/split.js";

import {
  addNode,
  addSegment,
  setLine,
  deleteLine,
  deleteSegment,
  deleteNode,
} from "../src/domain/railway/editing/topology.js";

import {
  connectAnchors,
} from "../src/domain/railway/editing/connection.js";

import {
  validateEditState,
} from "../src/domain/railway/editing/state.js";

import {
  anchorCoordinate,
} from "../src/domain/railway/anchor.js";

import {
  findStationRoute,
  findRoute,
} from "../src/domain/railway/routing.js";

import type {
  Coordinate,
  RailwayEditState,
  SegmentSplitIds,
} from "../src/domain/railway/types.js";

function createState(): RailwayEditState {
  return {
    network: {
      nodes: [
        { id: "a", coordinate: [0, 0] },
        { id: "b", coordinate: [0.1, 0] },
        { id: "c", coordinate: [0.2, 0] },
        { id: "d", coordinate: [0.3, 0] },

        // 新線接続用の未接続Node。
        { id: "e", coordinate: [0.05, 0.1] },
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
          id: "cd",
          startNodeId: "c",
          endNodeId: "d",
          coordinates: [
            [0.2, 0],
            [0.3, 0],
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
            { segmentId: "cd", reversed: false },
          ],
        },
        {
          id: "reverse",
          name: "逆方向の本線",
          segments: [
            { segmentId: "cd", reversed: true },
            { segmentId: "bc", reversed: true },
            { segmentId: "ab", reversed: true },
          ],
        },
      ],
    },

    stations: [
      {
        id: "A",
        name: "A駅",
        placement: "existing",
        anchor: {
          type: "segment",
          segmentId: "ab",
          offsetM: 3000,
        },
      },
      {
        id: "B",
        name: "B駅",
        placement: "existing",
        anchor: {
          type: "segment",
          segmentId: "ab",
          offsetM: 5000,
        },
      },
      {
        id: "C",
        name: "C駅",
        placement: "draft",
        anchor: {
          type: "segment",
          segmentId: "ab",
          offsetM: 8000,
        },
      },
    ],
  };
}

const splitIds: SegmentSplitIds = {
  nodeId: "split",
  firstSegmentId: "ab1",
  secondSegmentId: "ab2",
};

function assertNear(
  actual: number,
  expected: number,
  tolerance = 0.001,
): void {
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `Expected ${expected}, got ${actual}`,
  );
}

function assertCoordinateNear(
  actual: Coordinate,
  expected: Coordinate,
): void {
  assertNear(actual[0], expected[0], 1e-8);
  assertNear(actual[1], expected[1], 1e-8);
}

test("Nodeを追加する", () => {
  const state = createState();

  const next = addNode(state, {
    id: "f",
    coordinate: [0.4, 0],
  });

  assert.equal(next.network.nodes.length, 6);
  assert.equal(state.network.nodes.length, 5);
});

test("Segmentを追加する", () => {
  const state = createState();

  const next = addSegment(state, {
    id: "be",
    startNodeId: "b",
    endNodeId: "e",
    coordinates: [
      [0.1, 0],
      [0.05, 0.1],
    ],
    status: "planned",
    source: { type: "custom" },
  });

  assert.equal(next.network.segments.length, 4);
  assert.equal(state.network.segments.length, 3);
});

test("Segmentを分割する", () => {
  const state = createState();

  const result = splitSegment(
    state,
    "ab",
    5000,
    splitIds,
  );

  const index = validateEditState(result.state);

  assert.equal(index.nodes.size, 6);
  assert.equal(index.segments.size, 4);

  assert.equal(index.segments.has("ab"), false);
  assert.equal(index.segments.has("ab1"), true);
  assert.equal(index.segments.has("ab2"), true);

  assertNear(
    result.mapping.firstLengthM +
      result.mapping.secondLengthM,
    result.mapping.originalLengthM,
  );
});

test("分割によって駅のAnchorを再配置する", () => {
  const state = createState();

  const { state: next } = splitSegment(
    state,
    "ab",
    5000,
    splitIds,
  );

  const [a, b, c] = next.stations;

  assert.equal(a.anchor.type, "segment");

  if (a.anchor.type === "segment") {
    assert.equal(a.anchor.segmentId, "ab1");
    assertNear(a.anchor.offsetM, 3000);
  }

  assert.deepEqual(b.anchor, {
    type: "node",
    nodeId: "split",
  });

  assert.equal(c.anchor.type, "segment");

  if (c.anchor.type === "segment") {
    assert.equal(c.anchor.segmentId, "ab2");
    assertNear(c.anchor.offsetM, 3000);
  }

  assert.equal(c.placement, "draft");
});

test("分割しても駅の地理的な座標を維持する", () => {
  const state = createState();

  const oldIndex = validateEditState(state);

  const { state: next } = splitSegment(
    state,
    "ab",
    5000,
    splitIds,
  );

  const newIndex = validateEditState(next);

  for (let i = 0; i < state.stations.length; i++) {
    assertCoordinateNear(
      anchorCoordinate(
        oldIndex,
        state.stations[i].anchor,
      ),
      anchorCoordinate(
        newIndex,
        next.stations[i].anchor,
      ),
    );
  }
});

test("順方向の路線参照を更新する", () => {
  const { state } = splitSegment(
    createState(),
    "ab",
    5000,
    splitIds,
  );

  assert.deepEqual(
    state.network.lines[0].segments,
    [
      { segmentId: "ab1", reversed: false },
      { segmentId: "ab2", reversed: false },
      { segmentId: "bc", reversed: false },
      { segmentId: "cd", reversed: false },
    ],
  );
});

test("逆方向の路線参照を更新する", () => {
  const { state } = splitSegment(
    createState(),
    "ab",
    5000,
    splitIds,
  );

  assert.deepEqual(
    state.network.lines[1].segments,
    [
      { segmentId: "cd", reversed: true },
      { segmentId: "bc", reversed: true },
      { segmentId: "ab2", reversed: true },
      { segmentId: "ab1", reversed: true },
    ],
  );
});

test("Segment分割前後の駅間距離が一致する", () => {
  const state = createState();

  const before = findStationRoute(
    validateEditState(state),
    [state.stations[0], state.stations[2]],
  );

  const { state: next } = splitSegment(
    state,
    "ab",
    5000,
    splitIds,
  );

  const after = findStationRoute(
    validateEditState(next),
    [next.stations[0], next.stations[2]],
  );

  assert.ok(before);
  assert.ok(after);

  assertNear(
    before.distanceM,
    after.distanceM,
  );
});

test("Segment端点での分割を拒否する", () => {
  assert.throws(() => {
    splitSegment(
      createState(),
      "ab",
      0,
      splitIds,
    );
  });
});

test("重複する分割IDを拒否する", () => {
  assert.throws(() => {
    splitSegment(
      createState(),
      "ab",
      5000,
      {
        nodeId: "a",
        firstSegmentId: "ab1",
        secondSegmentId: "ab2",
      },
    );
  });
});

test("Segment途中から未接続Nodeに新線を接続する", () => {
  const result = connectAnchors(
    createState(),
    {
      type: "segment",
      segmentId: "ab",
      offsetM: 5000,
    },
    {
      type: "node",
      nodeId: "e",
    },
    {
      segmentId: "new-line",
      fromSplit: splitIds,
    },
  );

  assert.equal(result.fromNodeId, "split");
  assert.equal(result.toNodeId, "e");
  assert.equal(result.splits.length, 1);

  const index = validateEditState(result.state);

  assert.equal(index.segments.size, 5);

  const route = findRoute(index, [
    {
      type: "node",
      nodeId: "a",
    },
    {
      type: "node",
      nodeId: "e",
    },
  ]);

  assert.ok(route);

  assert.deepEqual(
    route.traversals.map(
      (entry) => entry.segmentId,
    ),
    ["ab1", "new-line"],
  );
});

test("同一Segment上の2地点を接続する", () => {
  const result = connectAnchors(
    createState(),
    {
      type: "segment",
      segmentId: "ab",
      offsetM: 2000,
    },
    {
      type: "segment",
      segmentId: "ab",
      offsetM: 9000,
    },
    {
      segmentId: "shortcut",

      fromSplit: {
        nodeId: "junction1",
        firstSegmentId: "ab1",
        secondSegmentId: "ab2",
      },

      toSplit: {
        nodeId: "junction2",
        firstSegmentId: "ab3",
        secondSegmentId: "ab4",
      },
    },
  );

  assert.equal(result.splits.length, 2);

  const index = validateEditState(result.state);

  assert.equal(index.nodes.size, 7);
  assert.equal(index.segments.size, 6);

  assert.deepEqual(
    result.state.network.lines[0].segments.map(
      (entry) => entry.segmentId,
    ),
    ["ab1", "ab3", "ab4", "bc", "cd"],
  );

  const shortcut = index.segments.get("shortcut");

  assert.ok(shortcut);

  assertNear(
    shortcut.geometry.lengthM,
    7000,
  );
});

test("同じ地点への接続を拒否する", () => {
  assert.throws(() => {
    connectAnchors(
      createState(),
      {
        type: "node",
        nodeId: "a",
      },
      {
        type: "node",
        nodeId: "a",
      },
      {
        segmentId: "invalid",
      },
    );
  });
});

test("駅が存在するSegmentの削除を拒否する", () => {
  assert.throws(() => {
    deleteSegment(
      createState(),
      "ab",
    );
  });
});

test("駅を含むSegmentの明示的な削除", () => {
  const next = deleteSegment(
    createState(),
    "ab",
    {
      deleteStations: true,
    },
  );

  assert.equal(next.stations.length, 0);

  assert.equal(
    next.network.segments.length,
    2,
  );
});

test("Segment削除後も端点の駅を維持する", () => {
  const state = createState();

  state.stations = [
    {
      id: "endpoint",
      name: "終端駅",
      placement: "existing",
      anchor: {
        type: "segment",
        segmentId: "ab",
        offsetM: 0,
      },
    },
  ];

  const next = deleteSegment(
    state,
    "ab",
  );

  assert.equal(next.stations.length, 1);

  assert.deepEqual(
    next.stations[0].anchor,
    {
      type: "node",
      nodeId: "a",
    },
  );
});

test("途中のSegmentを削除すると路線を分割する", () => {
  const next = deleteSegment(
    createState(),
    "bc",
  );

  const index = validateEditState(next);

  assert.equal(index.segments.size, 2);
  assert.equal(index.lines.size, 4);

  assert.deepEqual(
    index.lines.get("main")!.line.segments,
    [
      { segmentId: "ab", reversed: false },
    ],
  );

  assert.deepEqual(
    index.lines.get("main~2")!.line.segments,
    [
      { segmentId: "cd", reversed: false },
    ],
  );

  const route = findRoute(index, [
    {
      type: "node",
      nodeId: "a",
    },
    {
      type: "node",
      nodeId: "d",
    },
  ]);

  assert.equal(route, null);
});

test("未接続Nodeを削除する", () => {
  const next = deleteNode(
    createState(),
    "e",
  );

  assert.equal(next.network.nodes.length, 4);
});

test("接続済みNodeの削除を拒否する", () => {
  assert.throws(() => {
    deleteNode(createState(), "b");
  });
});

test("新しい路線を登録・更新する", () => {
  const state = createState();

  const added = setLine(state, {
    id: "new",
    name: "新路線",

    segments: [
      {
        segmentId: "ab",
        reversed: false,
      },
    ],
  });

  const updated = setLine(added, {
    id: "new",
    name: "新路線改称",

    segments: [
      {
        segmentId: "ab",
        reversed: false,
      },
    ],
  });

  const line = updated.network.lines.find(
    (entry) => entry.id === "new",
  );

  assert.equal(line?.name, "新路線改称");

  assert.equal(updated.network.lines.length, 3);
});

test("路線削除でSegmentを削除しない", () => {
  const next = deleteLine(
    createState(),
    "main",
  );

  assert.equal(next.network.lines.length, 1);

  assert.equal(
    next.network.segments.length,
    3,
  );

  assert.equal(next.stations.length, 3);
});

test("編集前の状態を変更しない", () => {
  const state = createState();

  const original = structuredClone(state);

  splitSegment(
    state,
    "ab",
    5000,
    splitIds,
  );

  assert.deepEqual(state, original);
});