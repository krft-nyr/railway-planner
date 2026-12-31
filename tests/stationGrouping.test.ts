import assert from "node:assert/strict";
import { test } from "node:test";
import { createStationMergeRequest } from "../app/stationGrouping.js";
import type { RailwayStation } from "../src/domain/railway/types.js";

function createStations(): RailwayStation[] {
  return ["a", "b", "c", "d"].map((id) => ({
    id,
    name: id === "a" || id === "b" ? "真縫" : "別の駅",
    anchor: { type: "node", nodeId: id },
    placement: "existing",
  }));
}

test("同名駅の統合候補は1つになる", () => {
  const request = createStationMergeRequest(
    createStations(), ["a", "b"], "b",
  );

  assert.deepEqual(request, {
    stationIds: ["a", "b"],
    primaryId: "b",
    names: ["真縫"],
  });
});

test("異なる駅名は重複なしで候補に含まれる", () => {
  const request = createStationMergeRequest(
    createStations(), ["a", "b", "c"], "c",
  );

  assert.deepEqual(request?.names, ["真縫", "別の駅"]);
});

test("統合済み駅の全マーカーから駅名候補を取得する", () => {
  const stations = createStations();
  stations[0] = { ...stations[0], groupId: "g1" };
  stations[1] = { ...stations[1], groupId: "g1", name: "別名" };

  const request = createStationMergeRequest(
    stations, ["a", "c"], "a",
  );

  assert.deepEqual(request?.stationIds, ["a", "b", "c"]);
  assert.deepEqual(request?.names, ["真縫", "別名", "別の駅"]);

  assert.equal(
    createStationMergeRequest(stations, ["a", "b"], "b"),
    null,
  );
});

test("不正な選択や仮設置駅から統合リクエストを作らない", () => {
  const stations = createStations();
  stations[3] = { ...stations[3], placement: "draft" };

  assert.equal(
    createStationMergeRequest(stations, ["a", "d"], "a"),
    null,
  );
  assert.equal(
    createStationMergeRequest(stations, ["a", "missing"], "a"),
    null,
  );
  assert.equal(
    createStationMergeRequest(stations, ["a", "b"], "c"),
    null,
  );
  assert.equal(
    createStationMergeRequest(stations, ["a", "b"], null),
    null,
  );
  assert.equal(
    createStationMergeRequest(stations, ["a"], "a"),
    null,
  );
});