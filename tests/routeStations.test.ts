import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  buildNetwork,
} from "../src/domain/railway/network.js";

import {
  findStationRoute,
} from "../src/domain/railway/routing.js";

import {
  collectRouteStations,
} from "../src/domain/railway/routeStations.js";

import type {
  RailwayNetwork,
  RailwayStation,
} from "../src/domain/railway/types.js";


const network: RailwayNetwork = {
  nodes: [
    {
      id: "a",
      coordinate: [142.0, 47.0],
    },
    {
      id: "b",
      coordinate: [142.1, 47.0],
    },
    {
      id: "c",
      coordinate: [142.2, 47.0],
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
        [142.0, 47.0],
        [142.1, 47.0],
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
        [142.1, 47.0],
        [142.2, 47.0],
      ],

      status: "active",
      source: {
        type: "custom",
      },
    },
    {
      id: "bd",

      startNodeId: "b",
      endNodeId: "d",

      coordinates: [
        [142.1, 47.0],
        [142.1, 47.1],
      ],

      status: "active",
      source: {
        type: "custom",
      },
    },
  ],

  lines: [],
};


const index = buildNetwork(network);

const lengthAB =
  index.segments.get("ab")!.geometry.lengthM;

const lengthBC =
  index.segments.get("bc")!.geometry.lengthM;


const outside: RailwayStation = {
  id: "outside",
  name: "経路外駅",

  placement: "existing",

  anchor: {
    type: "segment",
    segmentId: "ab",
    offsetM: lengthAB * 0.1,
  },
};


const start: RailwayStation = {
  id: "start",
  name: "起点駅",

  placement: "existing",

  anchor: {
    type: "segment",
    segmentId: "ab",
    offsetM: lengthAB * 0.2,
  },
};


const middle: RailwayStation = {
  id: "middle",
  name: "途中駅",

  placement: "draft",

  anchor: {
    type: "segment",
    segmentId: "ab",
    offsetM: lengthAB * 0.6,
  },
};


const junction: RailwayStation = {
  id: "junction",
  name: "分岐駅",

  placement: "existing",

  anchor: {
    type: "node",
    nodeId: "b",
  },
};


const end: RailwayStation = {
  id: "end",
  name: "終点駅",

  placement: "existing",

  anchor: {
    type: "segment",
    segmentId: "bc",
    offsetM: lengthBC * 0.5,
  },
};


const beyond: RailwayStation = {
  id: "beyond",
  name: "終点より先の駅",

  placement: "existing",

  anchor: {
    type: "node",
    nodeId: "c",
  },
};


const branch: RailwayStation = {
  id: "branch",
  name: "支線駅",

  placement: "existing",

  anchor: {
    type: "node",
    nodeId: "d",
  },
};


const stations = [
  outside,
  start,
  middle,
  junction,
  end,
  beyond,
  branch,
];


function assertClose(
  actual: number,
  expected: number,
): void {
  assert.ok(
    Math.abs(actual - expected) < 0.000001,

    `Expected ${expected}, got ${actual}`,
  );
}


test(
  "指定していない途中駅も通過順に抽出する",
  () => {
    const route = findStationRoute(
      index,
      [start, end],
    );

    assert.ok(route);

    const result = collectRouteStations(
      index,
      stations,
      route,
    );

    assert.deepEqual(
      result.map(
        (entry) => entry.station.id,
      ),

      [
        "start",
        "middle",
        "junction",
        "end",
      ],
    );

    assert.equal(
      result[0].cumulativeDistanceM,
      0,
    );

    assert.equal(
      result[0].distanceFromPreviousM,
      null,
    );

    assertClose(
      result[1].distanceFromPreviousM!,
      lengthAB * 0.4,
    );

    assertClose(
      result[2].distanceFromPreviousM!,
      lengthAB * 0.4,
    );

    assertClose(
      result[3].distanceFromPreviousM!,
      lengthBC * 0.5,
    );

    assertClose(
      result.at(-1)!.cumulativeDistanceM,

      route.distanceM,
    );
  },
);


test(
  "逆方向の経路にも対応する",
  () => {
    const route = findStationRoute(
      index,
      [end, start],
    );

    assert.ok(route);

    const result = collectRouteStations(
      index,
      stations,
      route,
    );

    assert.deepEqual(
      result.map(
        (entry) => entry.station.id,
      ),

      [
        "end",
        "junction",
        "middle",
        "start",
      ],
    );

    assertClose(
      result.at(-1)!.cumulativeDistanceM,

      route.distanceM,
    );
  },
);


test(
  "経由駅やSegment境界で同じ駅を重複させない",
  () => {
    const route = findStationRoute(
      index,

      [
        start,
        middle,
        junction,
        end,
      ],
    );

    assert.ok(route);

    const result = collectRouteStations(
      index,
      stations,
      route,
    );

    assert.deepEqual(
      result.map(
        (entry) => entry.station.id,
      ),

      [
        "start",
        "middle",
        "junction",
        "end",
      ],
    );
  },
);


test(
  "往復経路では同じ駅の再通過を保持する",
  () => {
    const route = findStationRoute(
      index,

      [
        start,
        end,
        start,
      ],
    );

    assert.ok(route);

    const result = collectRouteStations(
      index,
      stations,
      route,
    );

    assert.deepEqual(
      result.map(
        (entry) => entry.station.id,
      ),

      [
        "start",
        "middle",
        "junction",
        "end",
        "junction",
        "middle",
        "start",
      ],
    );

    assertClose(
      result.at(-1)!.cumulativeDistanceM,

      route.distanceM,
    );
  },
);


test(
  "同一駅を起終点に指定した場合にも対応する",
  () => {
    const route = findStationRoute(
      index,

      [start, start],
    );

    assert.ok(route);

    const result = collectRouteStations(
      index,
      stations,
      route,
    );

    assert.equal(result.length, 1);

    assert.equal(result[0].station.id, "start");

    assert.equal(
      result[0].cumulativeDistanceM,
      0,
    );
  },
);

test("経路外の統合駅マーカーは一覧に含めない", () => {
  const groupedStations = stations.map((station) =>
    station.id === "middle" || station.id === "branch"
      ? { ...station, groupId: "group-middle" }
      : station,
  );

  const route = findStationRoute(index, [start, end]);
  assert.ok(route);

  const result = collectRouteStations(
    index,
    groupedStations,
    route,
    ["start", "end"],
  );

  assert.deepEqual(
    result.map((entry) => entry.station.id),
    ["start", "middle", "junction", "end"],
  );
});

test("連続する統合駅マーカーを1駅にまとめる", () => {
  const groupedStations = stations.map((station) =>
    station.id === "middle" || station.id === "junction"
      ? { ...station, groupId: "group-middle" }
      : station,
  );

  const route = findStationRoute(index, [start, end]);
  assert.ok(route);

  const result = collectRouteStations(
    index,
    groupedStations,
    route,
    ["start", "end"],
  );

  assert.deepEqual(
    result.map((entry) => entry.station.id),
    ["start", "junction", "end"],
  );

  assertClose(
    result[1]!.distanceFromPreviousM!,
    lengthAB * 0.8,
  );

  assertClose(
    result[2]!.distanceFromPreviousM!,
    lengthBC * 0.5,
  );

  assertClose(
    result.at(-1)!.cumulativeDistanceM,
    route.distanceM,
  );
});

test("統合駅を経由駅に指定するとそのマーカーを優先する", () => {
  const groupedStations = stations.map((station) =>
    station.id === "middle" || station.id === "junction"
      ? { ...station, groupId: "group-middle" }
      : station,
  );

  const route = findStationRoute(
    index,
    [start, middle, end],
  );

  assert.ok(route);

  const result = collectRouteStations(
    index,
    groupedStations,
    route,
    ["start", "middle", "end"],
  );

  assert.deepEqual(
    result.map((entry) => entry.station.id),
    ["start", "middle", "end"],
  );

  assertClose(
    result[1]!.distanceFromPreviousM!,
    lengthAB * 0.4,
  );

  assertClose(
    result[2]!.distanceFromPreviousM!,
    lengthAB * 0.4 + lengthBC * 0.5,
  );
});

test("統合駅を含む経路を反転しても採用されるマーカーが変わらない", () => {
  const groupedStations = stations.map((station) =>
    station.id === "middle" || station.id === "junction"
      ? { ...station, groupId: "group-middle" }
      : station,
  );

  const forward = findStationRoute(index, [start, end]);
  const reverse = findStationRoute(index, [end, start]);

  assert.ok(forward);
  assert.ok(reverse);

  const forwardStations = collectRouteStations(
    index,
    groupedStations,
    forward,
    ["start", "end"],
  );

  const reverseStations = collectRouteStations(
    index,
    groupedStations,
    reverse,
    ["end", "start"],
  );

  assert.deepEqual(
    forwardStations.map((entry) => entry.station.id),
    reverseStations.map((entry) => entry.station.id).reverse(),
  );

  assertClose(
    forwardStations[1]!.distanceFromPreviousM!,
    reverseStations[2]!.distanceFromPreviousM!,
  );

  assertClose(
    forwardStations[2]!.distanceFromPreviousM!,
    reverseStations[1]!.distanceFromPreviousM!,
  );
});

test("往復経路では統合駅の再通過を保持する", () => {
  const groupedStations = stations.map((station) =>
    station.id === "middle" || station.id === "junction"
      ? { ...station, groupId: "group-middle" }
      : station,
  );

  const route = findStationRoute(
    index,
    [start, end, start],
  );

  assert.ok(route);

  const result = collectRouteStations(
    index,
    groupedStations,
    route,
    ["start", "end", "start"],
  );

  assert.deepEqual(
    result.map((entry) => entry.station.id),
    ["start", "junction", "end", "junction", "start"],
  );

  assertClose(
    result.at(-1)!.cumulativeDistanceM,
    route.distanceM,
  );
});

test("同一統合駅の異なるマーカーを明示指定した場合は両方保持する", () => {
  const groupedStations = stations.map((station) =>
    station.id === "middle" || station.id === "junction"
      ? { ...station, groupId: "group-middle" }
      : station,
  );

  const route = findStationRoute(
    index,
    [start, middle, junction, end],
  );

  assert.ok(route);

  const result = collectRouteStations(
    index,
    groupedStations,
    route,
    ["start", "middle", "junction", "end"],
  );

  assert.deepEqual(
    result.map((entry) => entry.station.id),
    ["start", "middle", "junction", "end"],
  );
});