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