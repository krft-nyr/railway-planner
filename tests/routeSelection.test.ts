import assert from "node:assert/strict";
import test from "node:test";

import {
  validateEditState,
} from "../src/domain/railway/editing/state.js";

import {
  createEmptyRouteSelection,
  resolveRouteSelection,
} from "../src/domain/railway/routeSelection.js";

import type {
  RailwayEditState,
} from "../src/domain/railway/types.js";


function createTestState(): RailwayEditState {
  return {
    network: {
      nodes: [
        {
          id: "a",
          coordinate: [142, 47],
        },
        {
          id: "b",
          coordinate: [142.1, 47],
        },
        {
          id: "c",
          coordinate: [142.2, 47],
        },
        {
          id: "d",
          coordinate: [142.1, 47.1],
        },
      ],

      segments: [
        {
          id: "ab",

          startNodeId: "a",
          endNodeId: "b",

          coordinates: [
            [142, 47],
            [142.1, 47],
          ],

          status: "active",

          source: {
            type: "custom",
          },
        },
        {
          id: "bc",

          startNodeId: "b",
          endNodeId: "c",

          coordinates: [
            [142.1, 47],
            [142.2, 47],
          ],

          status: "active",

          source: {
            type: "custom",
          },
        },
      ],

      lines: [
        {
          id: "line-1",

          name: "テスト路線",

          segments: [
            {
              segmentId: "ab",
              reversed: false,
            },
            {
              segmentId: "bc",
              reversed: false,
            },
          ],
        },
      ],
    },

    stations: [
      {
        id: "station-a",
        name: "A駅",

        anchor: {
          type: "node",
          nodeId: "a",
        },

        placement: "existing",
      },
      {
        id: "station-b",
        name: "B駅",

        anchor: {
          type: "node",
          nodeId: "b",
        },

        placement: "existing",
      },
      {
        id: "station-c",
        name: "C駅",

        anchor: {
          type: "node",
          nodeId: "c",
        },

        placement: "existing",
      },
      {
        id: "station-d",
        name: "D駅",

        anchor: {
          type: "node",
          nodeId: "d",
        },

        placement: "existing",
      },
    ],
  };
}


test(
  "起終点が未指定の場合はincompleteを返す",
  () => {
    const state = createTestState();

    const index = validateEditState(state);

    const resolution = resolveRouteSelection(
      index,
      state.stations,
      createEmptyRouteSelection(),
    );

    assert.equal(
      resolution.status,
      "incomplete",
    );
  },
);


test(
  "起点・終点を指定して経路探索できる",
  () => {
    const state = createTestState();

    const index = validateEditState(state);

    const resolution = resolveRouteSelection(
      index,
      state.stations,
      {
        startStationId: "station-a",
        viaStationIds: [],
        endStationId: "station-c",
      },
    );

    assert.equal(
      resolution.status,
      "ready",
    );

    if (resolution.status !== "ready") {
      assert.fail();
    }

    assert.ok(
      resolution.result.distanceM > 0,
    );

    assert.equal(
      resolution.result.legs.length,
      1,
    );
  },
);


test(
  "指定した経由駅を順番に通る",
  () => {
    const state = createTestState();

    const index = validateEditState(state);

    const resolution = resolveRouteSelection(
      index,
      state.stations,
      {
        startStationId: "station-a",

        viaStationIds: [
          "station-c",
          "station-b",
        ],

        endStationId: "station-a",
      },
    );

    assert.equal(
      resolution.status,
      "ready",
    );

    if (resolution.status !== "ready") {
      assert.fail();
    }

    assert.equal(
      resolution.result.legs.length,
      3,
    );

    assert.deepEqual(
      resolution.result.legs.map(
        (leg) => leg.to,
      ),
      [
        {
          type: "node",
          nodeId: "c",
        },
        {
          type: "node",
          nodeId: "b",
        },
        {
          type: "node",
          nodeId: "a",
        },
      ],
    );
  },
);


test(
  "存在しない駅が指定された場合はinvalidを返す",
  () => {
    const state = createTestState();

    const index = validateEditState(state);

    const resolution = resolveRouteSelection(
      index,
      state.stations,
      {
        startStationId: "station-a",
        viaStationIds: ["unknown"],
        endStationId: "station-c",
      },
    );

    assert.equal(
      resolution.status,
      "invalid",
    );
  },
);


test(
  "接続されていない駅との経路はunreachableを返す",
  () => {
    const state = createTestState();

    const index = validateEditState(state);

    const resolution = resolveRouteSelection(
      index,
      state.stations,
      {
        startStationId: "station-a",
        viaStationIds: [],
        endStationId: "station-d",
      },
    );

    assert.equal(
      resolution.status,
      "unreachable",
    );
  },
);

test("統合駅のどちらを起点に指定しても最適なマーカーを選択する", () => {
  const state = createTestState();

  state.stations[0]!.groupId = "group-ab";
  state.stations[1]!.groupId = "group-ab";

  const index = validateEditState(state);

  for (const startStationId of ["station-a", "station-b"]) {
    const resolution = resolveRouteSelection(
      index,
      state.stations,
      {
        startStationId,
        viaStationIds: [],
        endStationId: "station-c",
      },
    );

    if (resolution.status !== "ready") {
      assert.fail("経路探索に失敗した");
    }

    assert.equal(resolution.resolvedStartStationId, "station-b");
    assert.equal(resolution.resolvedEndStationId, "station-c");
    assert.deepEqual(resolution.result.legs[0]?.from, {
      type: "node",
      nodeId: "b",
    });
  }
});

test("統合駅のどちらを終点に指定しても最適なマーカーを選択する", () => {
  const state = createTestState();

  state.stations[0]!.groupId = "group-ab";
  state.stations[1]!.groupId = "group-ab";

  const index = validateEditState(state);

  for (const endStationId of ["station-a", "station-b"]) {
    const resolution = resolveRouteSelection(
      index,
      state.stations,
      {
        startStationId: "station-c",
        viaStationIds: [],
        endStationId,
      },
    );

    if (resolution.status !== "ready") {
      assert.fail("経路探索に失敗した");
    }

    assert.equal(resolution.resolvedStartStationId, "station-c");
    assert.equal(resolution.resolvedEndStationId, "station-b");
    assert.deepEqual(resolution.result.legs[0]?.to, {
      type: "node",
      nodeId: "b",
    });
  }
});

test("起点と終点が両方とも統合駅の場合に到達可能な組み合わせを選択する", () => {
  const state = createTestState();

  state.stations[0]!.groupId = "group-ab";
  state.stations[1]!.groupId = "group-ab";
  state.stations[2]!.groupId = "group-cd";
  state.stations[3]!.groupId = "group-cd";

  const index = validateEditState(state);

  const resolution = resolveRouteSelection(
    index,
    state.stations,
    {
      startStationId: "station-a",
      viaStationIds: [],
      endStationId: "station-d",
    },
  );

  if (resolution.status !== "ready") {
    assert.fail("経路探索に失敗した");
  }

  assert.equal(resolution.resolvedStartStationId, "station-b");
  assert.equal(resolution.resolvedEndStationId, "station-c");
});

test("統合駅を経由駅に指定した場合は指定マーカーを維持する", () => {
  const state = createTestState();

  state.stations[0]!.groupId = "group-ab";
  state.stations[1]!.groupId = "group-ab";

  const index = validateEditState(state);

  const routeA = resolveRouteSelection(
    index,
    state.stations,
    {
      startStationId: "station-c",
      viaStationIds: ["station-a"],
      endStationId: "station-c",
    },
  );

  const routeB = resolveRouteSelection(
    index,
    state.stations,
    {
      startStationId: "station-c",
      viaStationIds: ["station-b"],
      endStationId: "station-c",
    },
  );

  if (routeA.status !== "ready" || routeB.status !== "ready") {
    assert.fail("経路探索に失敗した");
  }

  assert.deepEqual(routeA.result.legs[0]?.to, {
    type: "node",
    nodeId: "a",
  });

  assert.deepEqual(routeB.result.legs[0]?.to, {
    type: "node",
    nodeId: "b",
  });

  assert.ok(routeA.result.distanceM > routeB.result.distanceM);
});

test("駅を統合しても物理的に接続されていないマーカー間は移動できない", () => {
  const state = createTestState();

  state.stations[0]!.groupId = "group-ad";
  state.stations[3]!.groupId = "group-ad";

  const index = validateEditState(state);

  const resolution = resolveRouteSelection(
    index,
    state.stations,
    {
      startStationId: "station-b",
      viaStationIds: ["station-d"],
      endStationId: "station-c",
    },
  );

  assert.equal(resolution.status, "unreachable");
});