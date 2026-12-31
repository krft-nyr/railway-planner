import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateCurvature,
  calculatePlanarCurvature,
  projectToLocalMeters,
  sampleGeometryCurvature,
} from "../src/domain/railway/curvature.js";
import type { Coordinate } from "../src/domain/railway/types.js";
import type { RailwayGeometry } from "../src/domain/railway/geometry.js";

function assertClose(
  actual: number,
  expected: number,
  tolerance = 0.000001,
): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `Expected ${expected}, got ${actual}`,
  );
}

// 真円R400の3点を局所座標で定義する。
const a = { xM: -400, yM: 400 };
const b = { xM: 0, yM: 0 };
const c = { xM: 400, yM: 400 };

// 北緯47度付近に正距方位図法の逆変換で配置した同じ3点。
const geoA: Coordinate = [
  142.69472502592518,
  47.003597160345436,
];

const geoB: Coordinate = [142.7, 47];

const geoC: Coordinate = [
  142.70527497407477,
  47.003597160345436,
];

test("平面上の3点からR400の左曲線を算出する", () => {
  const result = calculatePlanarCurvature(a, b, c);

  if (result.kind !== "curve") {
    assert.fail("曲線として認識されなかった");
  }

  assertClose(result.radiusM, 400);
  assertClose(result.curvaturePerM, 1 / 400);
  assertClose(result.turnAngleDeg, 90);
  assert.equal(result.direction, "left");
});

test("逆方向では半径を維持して曲率の符号を反転する", () => {
  const result = calculatePlanarCurvature(c, b, a);

  if (result.kind !== "curve") {
    assert.fail("曲線として認識されなかった");
  }

  assertClose(result.radiusM, 400);
  assertClose(result.curvaturePerM, -1 / 400);
  assertClose(result.turnAngleDeg, -90);
  assert.equal(result.direction, "right");
});

test("異なる間隔で配置した真円上の3点も同じ半径を返す", () => {
  const point = (degrees: number) => ({
    xM: 500 * Math.cos(degrees * Math.PI / 180),
    yM: 500 * Math.sin(degrees * Math.PI / 180),
  });

  const result = calculatePlanarCurvature(
    point(0),
    point(10),
    point(40),
  );

  if (result.kind !== "curve") {
    assert.fail();
  }

  assertClose(result.radiusM, 500);
});

test("直線の半径はnullで曲率は0になる", () => {
  const result = calculatePlanarCurvature(
    { xM: 0, yM: 0 },
    { xM: 100, yM: 0 },
    { xM: 300, yM: 0 },
  );

  assert.equal(result.kind, "straight");
  assert.equal(result.radiusM, null);
  assert.equal(result.curvaturePerM, 0);
});

test("重複座標や極端に短い区間では算出不能を返す", () => {
  for (const middle of [
    { xM: 0, yM: 0 },
    { xM: 0.01, yM: 0 },
  ]) {
    const result = calculatePlanarCurvature(
      { xM: 0, yM: 0 },
      middle,
      { xM: 100, yM: 100 },
    );

    if (result.kind !== "unavailable") {
      assert.fail();
    }

    assert.equal(result.reason, "short-baseline");
  }
});

test("直線上の折返しを直線として扱わない", () => {
  const result = calculatePlanarCurvature(
    { xM: 0, yM: 0 },
    { xM: 100, yM: 0 },
    { xM: 50, yM: 0 },
  );

  if (result.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(result.reason, "reversal");
});

test("サハリン付近の緯度経度からR400を算出する", () => {
  const result = calculateCurvature(geoA, geoB, geoC);

  if (result.kind !== "curve") {
    assert.fail();
  }

  assertClose(result.radiusM, 400, 0.001);
  assert.equal(result.direction, "left");
});

test("十分離れた座標では投影範囲外を返す", () => {
  const result = calculateCurvature(
    [142, 47],
    geoB,
    geoC,
  );

  if (result.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(result.reason, "projection-range");
});

test("経度180度を跨ぐ局所投影にも対応する", () => {
  const result = projectToLocalMeters(
    [179.999, 0],
    [-179.999, 0],
  );

  assert.ok(result);
  assertClose(result.xM, 222.3901605, 0.001);
  assertClose(result.yM, 0);
});

test("線形の内部座標点の曲率と累積距離を取得する", () => {
  const chordM = Math.SQRT2 * 400;

  const geometry: RailwayGeometry = {
    coordinates: [geoA, geoB, geoC],
    cumulativeDistancesM: [0, chordM, chordM * 2],
    lengthM: chordM * 2,
  };

  const samples = sampleGeometryCurvature(geometry);

  assert.equal(samples.length, 1);
  assert.equal(samples[0].coordinateIndex, 1);
  assert.deepEqual(samples[0].coordinate, geoB);
  assertClose(samples[0].offsetM, chordM);

  const result = samples[0].curvature;

  if (result.kind !== "curve") {
    assert.fail();
  }

  assertClose(result.radiusM, 400, 0.001);
});

test("2点しかない線形には曲率サンプルを生成しない", () => {
  const geometry: RailwayGeometry = {
    coordinates: [geoA, geoB],
    cumulativeDistancesM: [0, Math.SQRT2 * 400],
    lengthM: Math.SQRT2 * 400,
  };

  assert.deepEqual(sampleGeometryCurvature(geometry), []);
});