import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createEmptyStationSelection,
  updateStationSelection,
  countStationIdentities,
} from "../app/stationSelection.js";

import type { RailwayStation } from "../src/domain/railway/types.js";

const stations: RailwayStation[] = ["a", "b", "c", "d"].map((id) => ({
  id,
  name: id.toUpperCase(),
  anchor: { type: "node", nodeId: id },
  placement: "existing",
  groupId: id === "a" || id === "b" ? "g1" : undefined,
}));

test("通常クリックではグループ全体を選択する", () => {
  const selected = updateStationSelection(
    stations, createEmptyStationSelection(), "b", "group",
  );

  assert.deepEqual(selected, {
    primaryId: "b",
    stationIds: ["a", "b"],
  });
});

test("Shiftクリックで独立した駅を追加し重複なく解除する", () => {
  let selected = updateStationSelection(
    stations, createEmptyStationSelection(), "c", "group",
  );

  selected = updateStationSelection(
    stations, selected, "d", "toggle-group",
  );

  assert.deepEqual(selected, {
    primaryId: "d",
    stationIds: ["c", "d"],
  });

  selected = updateStationSelection(
    stations, selected, "d", "toggle-group",
  );

  assert.deepEqual(selected, {
    primaryId: "c",
    stationIds: ["c"],
  });
});

test("Shiftクリックでグループ全体を追加・解除する", () => {
  let selected = updateStationSelection(
    stations, createEmptyStationSelection(), "c", "group",
  );

  selected = updateStationSelection(
    stations, selected, "a", "toggle-group",
  );

  assert.deepEqual(selected, {
    primaryId: "a",
    stationIds: ["c", "a", "b"],
  });

  selected = updateStationSelection(
    stations, selected, "b", "toggle-group",
  );

  assert.deepEqual(selected, {
    primaryId: "c",
    stationIds: ["c"],
  });

  selected = updateStationSelection(
    stations, selected, "c", "toggle-group",
  );

  assert.deepEqual(selected, createEmptyStationSelection());
});

test("通常クリックと空白クリックで選択状態をリセットできる", () => {
  let selected = updateStationSelection(
    stations, createEmptyStationSelection(), "a", "group",
  );

  selected = updateStationSelection(
    stations, selected, "c", "group",
  );

  assert.deepEqual(selected, {
    primaryId: "c",
    stationIds: ["c"],
  });

  selected = updateStationSelection(
    stations, selected, null, "group",
  );

  assert.deepEqual(selected, createEmptyStationSelection());
});

test("経路設定や仮操作では統合駅でもマーカー単位で選択できる", () => {
  const selected = updateStationSelection(
    stations, createEmptyStationSelection(), "b", "single",
  );

  assert.deepEqual(selected, {
    primaryId: "b",
    stationIds: ["b"],
  });
});

test("統合駅とマーカー数を区別する", () => {
  assert.equal(countStationIdentities(stations.slice(0, 2)), 1);
  assert.equal(countStationIdentities(stations.slice(0, 3)), 2);
  assert.equal(countStationIdentities(stations), 3);
  assert.equal(countStationIdentities([]), 0);
});