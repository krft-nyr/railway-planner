import assert from "node:assert/strict";
import { test } from "node:test";

import {
  expandStationSelection,
  getStationGroupMembers,
  mergeStations,
  splitStationGroup,
  removeSingletonStationGroups,
} from "../src/domain/railway/editing/stationGroups.js";

import type { RailwayStation } from "../src/domain/railway/types.js";

function createStations(): RailwayStation[] {
  return ["a", "b", "c", "d", "e"].map((id) => ({
    id,
    name: id.toUpperCase(),
    anchor: { type: "node", nodeId: id },
    placement: "existing",
  }));
}

test("駅統合は駅ID・アンカー・設置状態を維持する", () => {
  const original = createStations();
  const result = mergeStations(original, ["a", "b"], {
    groupId: "g1",
  });

  assert.equal(result.length, original.length);
  assert.deepEqual(
    result.map(({ groupId, ...station }) => station),
    original,
  );
  assert.deepEqual(
    getStationGroupMembers(result, "a").map((s) => s.id),
    ["a", "b"],
  );
  assert.equal(original[0].groupId, undefined);
  assert.equal(result[2], original[2]);
});

test("駅名を統一するか維持するか選択できる", () => {
  const original = createStations();
  const result = mergeStations(original, ["a", "b"], {
    groupId: "g1",
    name: " 統合駅 ",
  });

  assert.deepEqual(
    result.slice(0, 2).map((s) => s.name),
    ["統合駅", "統合駅"],
  );

  const unchangedNames = mergeStations(original, ["a", "b"], {
    groupId: "g1",
  });

  assert.deepEqual(
    unchangedNames.map((s) => s.name),
    original.map((s) => s.name),
  );
});

test("既存グループを丸ごと選択し別グループと統合できる", () => {
  let stations = createStations();

  stations = mergeStations(stations, ["a", "b"], {
    groupId: "g1",
  });
  stations = mergeStations(stations, ["c", "d"], {
    groupId: "g2",
  });

  assert.deepEqual(
    expandStationSelection(stations, ["b", "d"]).map((s) => s.id),
    ["a", "b", "c", "d"],
  );

  const result = mergeStations(stations, ["b", "d"], {
    groupId: "g3",
  });

  assert.deepEqual(
    result.map((s) => s.groupId),
    ["g3", "g3", "g3", "g3", undefined],
  );
});

test("統合解除はグループ全体に適用し駅名を維持する", () => {
  const stations = mergeStations(createStations(), ["a", "b"], {
    groupId: "g1",
    name: "統合駅",
  });

  const result = splitStationGroup(stations, "b");

  assert.ok(result.every((s) => s.groupId === undefined));
  assert.deepEqual(
    result.map((s) => s.name),
    stations.map((s) => s.name),
  );
  assert.equal(splitStationGroup(result, "a"), result);
});

test("無効な統合は変更を発生させない", () => {
  const stations = mergeStations(createStations(), ["a", "b"], {
    groupId: "g1",
  });

  assert.equal(
    mergeStations(stations, ["a", "b"], { groupId: "g2" }),
    stations,
  );
  assert.equal(
    mergeStations(stations, ["c", "c"], { groupId: "g2" }),
    stations,
  );
  assert.equal(
    mergeStations(stations, ["c", "missing"], { groupId: "g2" }),
    stations,
  );
  assert.equal(
    mergeStations(stations, ["c", "d"], { groupId: "g1" }),
    stations,
  );
  assert.equal(
    mergeStations(stations, ["c", "d"], { groupId: " " }),
    stations,
  );
  assert.equal(
    mergeStations(stations, ["c", "d"], { groupId: "g2", name: " " }),
    stations,
  );

  stations[4] = { ...stations[4], placement: "draft" };

  assert.equal(
    mergeStations(stations, ["c", "e"], { groupId: "g2" }),
    stations,
  );
});

test("削除によって1駅になったグループは解除する", () => {
  const stations = mergeStations(createStations(), ["a", "b", "c"], {
    groupId: "g1",
  });

  const two = removeSingletonStationGroups(
    stations.filter((s) => s.id !== "a"),
  );
  assert.equal(two[0].groupId, "g1");

  const one = removeSingletonStationGroups(
    two.filter((s) => s.id !== "b"),
  );
  assert.equal(one[0].groupId, undefined);
});