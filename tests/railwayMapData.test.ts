import assert from "node:assert/strict";
import test from "node:test";

import type {
  RailwayEditState,
} from "../src/domain/railway/types.js";

import {
  createRailwayMapData,
} from "../app/railwayMapData.js";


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
      ],

      segments: [
        {
          id: "segment-1",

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
      ],

      lines: [
        {
          id: "line-1",
          name: "本線",

          segments: [
            {
              segmentId: "segment-1",
              reversed: false,
            },
          ],
        },
        {
          id: "line-2",
          name: "支線",

          segments: [
            {
              segmentId: "segment-1",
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
          type: "segment",
          segmentId: "segment-1",
          offsetM: 500,
        },

        placement: "draft",
      },
    ],
  };
}


test(
  "共有セグメントを重複描画しない",
  () => {
    const data = createRailwayMapData(
      createTestState(),
    );

    assert.equal(
      data.railway.features.length,
      1,
    );
  },
);


test(
  "Node Anchorから駅の位置を取得する",
  () => {
    const data = createRailwayMapData(
      createTestState(),
    );

    assert.deepEqual(
      data.stations[0].coordinate,
      [142, 47],
    );
  },
);


test(
  "Segment Anchorから駅の位置を取得する",
  () => {
    const data = createRailwayMapData(
      createTestState(),
    );

    const [longitude, latitude] =
      data.stations[1].coordinate;

    assert.ok(longitude > 142);

    assert.ok(longitude < 142.1);

    assert.ok(
      Number.isFinite(latitude),
    );
  },
);


test(
  "仮設置駅も描画対象に含まれる",
  () => {
    const data = createRailwayMapData(
      createTestState(),
    );

    assert.equal(
      data.stations.length,
      2,
    );

    assert.equal(
      data.stations[1].station.placement,
      "draft",
    );
  },
);