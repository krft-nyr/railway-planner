import assert from "node:assert/strict";
import test from "node:test";
import { collectCircularCurveSections } from "../src/domain/railway/curveSections.js";
import type { AdaptiveCurvatureSample } from "../src/domain/railway/adaptiveCurvature.js";

function sample(
  index: number,
  offsetM: number,
  radiusM = 300,
  direction: "left" | "right" = "left",
  agreement: AdaptiveCurvatureSample["agreement"] = "consistent",
): AdaptiveCurvatureSample {
  return {
    coordinateIndex: index,
    coordinate: [142, 47],
    offsetM,
    windowStartM: Math.max(0, offsetM - 100),
    windowEndM: offsetM + 100,
    pointCount: 5,
    fit: {
      kind: "curve",
      radiusM,
      curvaturePerM: (direction === "left" ? 1 : -1) / radiusM,
      direction,
      error: { rmsM: 0.3, maxM: 0.6 },
    },
    halfWindowM: 100,
    validWindowCount: agreement === "single" ? 1 : 2,
    agreement,
    attempts: [],
  };
}

test("半径が安定したサンプルを距離加重中央値で統合する", () => {
  const sections = collectCircularCurveSections([
    sample(1, 10, 300),
    sample(2, 20, 320),
    sample(3, 110, 330, "left", "single"),
    sample(4, 200, 310),
  ]);

  assert.equal(sections.length, 1);

  const section = sections[0];

  assert.equal(section.startOffsetM, 10);
  assert.equal(section.endOffsetM, 200);
  assert.equal(section.lengthM, 190);
  assert.equal(section.radiusM, 320);
  assert.equal(section.minEstimatedRadiusM, 300);
  assert.equal(section.maxEstimatedRadiusM, 330);
  assert.equal(section.consistentSampleCount, 3);
  assert.equal(section.sampleCount, 4);
  assert.equal(section.curvaturePerM, 1 / 320);
});

test("区間全体の半径比が上限を超えたら分離する", () => {
  const sections = collectCircularCurveSections(
    [300, 320, 350, 380, 410, 450].map(
      (radius, i) => sample(i + 1, (i + 1) * 30, radius),
    ),
  );

  assert.equal(sections.length, 2);

  assert.deepEqual(
    sections.map((s) => [s.startOffsetM, s.endOffsetM]),
    [[30, 90], [120, 180]],
  );
});

test("左右反転、欠損、窓の不一致、座標の飛びを跨がない", () => {
  const left = [1, 2, 3].map(
    (i) => sample(i, i * 30),
  );

  const right = [4, 5, 6].map(
    (i) => sample(i, i * 30, 300, "right"),
  );

  const conflict = sample(7, 210, 300, "right", "conflicting");

  const unavailable: AdaptiveCurvatureSample = {
    ...sample(11, 330),
    fit: {
      kind: "unavailable",
      reason: "sparse-points",
      radiusM: null,
      curvaturePerM: null,
      direction: null,
      error: null,
    },
    agreement: "none",
  };

  const sections = collectCircularCurveSections([
    ...left,
    ...right,
    conflict,
    ...[8, 9, 10].map((i) => sample(i, i * 30, 300, "right")),
    unavailable,
    ...[12, 13, 14].map((i) => sample(i, i * 30)),
    ...[16, 17, 18].map((i) => sample(i, i * 30)),
    ...[19, 20, 21].map((i) => sample(i, i * 30 + 200)),
  ]);

  assert.deepEqual(
    sections.map((s) => [
      s.startCoordinateIndex,
      s.endCoordinateIndex,
    ]),
    [[1, 3], [4, 6], [8, 10], [12, 14], [16, 18], [19, 21]],
  );

  assert.equal(sections[1].curvaturePerM, -1 / 300);
});

test("短い区間や単独窓だけの区間は採用しない", () => {
  assert.deepEqual(
    collectCircularCurveSections([
      sample(1, 10),
      sample(2, 100),
    ]),
    [],
  );

  assert.deepEqual(
    collectCircularCurveSections(
      [1, 2, 3].map((i) => sample(i, i * 5)),
    ),
    [],
  );

  assert.deepEqual(
    collectCircularCurveSections(
      [1, 2, 3].map(
        (i) => sample(i, i * 30, 300, "left", "single"),
      ),
    ),
    [],
  );
});

test("直線サンプルを境に区間を分離する", () => {
  const straight: AdaptiveCurvatureSample = {
    ...sample(4, 120),
    fit: {
      kind: "straight",
      radiusM: null,
      curvaturePerM: 0,
      direction: null,
      error: { rmsM: 0, maxM: 0 },
    },
  };

  const sections = collectCircularCurveSections([
    ...[1, 2, 3].map((i) => sample(i, i * 30)),
    straight,
    ...[5, 6, 7].map((i) => sample(i, i * 30)),
  ]);

  assert.deepEqual(
    sections.map((s) => [s.startOffsetM, s.endOffsetM]),
    [[30, 90], [150, 210]],
  );
});

test("逆順入力を拒否する", () => {
  assert.throws(() =>
    collectCircularCurveSections([
      sample(2, 60),
      sample(1, 30),
    ]),
  );
});