import assert from "node:assert/strict";
import test from "node:test";
import {
  fitPlanarCurvature,
  sampleFittedCurvature,
} from "../src/domain/railway/curvatureFit.js";
import type { RailwayGeometry } from "../src/domain/railway/geometry.js";
import type { LocalMeterCoordinate } from "../src/domain/railway/curvature.js";

function circlePoints(
  radiusM: number,
  angles: readonly number[],
  noise: readonly number[] = [],
): LocalMeterCoordinate[] {
  return angles.map((degrees, i) => {
    const angle = degrees * Math.PI / 180;
    const radius = radiusM + (noise[i] ?? 0);

    return {
      xM: radius * Math.cos(angle),
      yM: radius * Math.sin(angle),
    };
  });
}

function straightGeometry(offsets: number[]): RailwayGeometry {
  return {
    coordinates: offsets.map(
      (offset): [number, number] => [
        offset / 6371008.8 * 180 / Math.PI,
        0,
      ],
    ),
    cumulativeDistancesM: offsets,
    lengthM: offsets.at(-1)!,
  };
}

test("不均等な間隔の複数点からR400の円を近似する", () => {
  const points = circlePoints(
    400,
    [-20, -12, -5, 0, 7, 14, 20],
  );

  const result = fitPlanarCurvature(points);

  if (result.kind !== "curve") {
    assert.fail();
  }

  assert.ok(Math.abs(result.radiusM - 400) < 0.000001);
  assert.ok(result.error.rmsM < 0.000001);
  assert.equal(result.direction, "left");

  const reversed = fitPlanarCurvature([...points].reverse());

  if (reversed.kind !== "curve") {
    assert.fail();
  }

  assert.ok(
    Math.abs(reversed.radiusM - result.radiusM) < 0.000001,
  );
  assert.equal(reversed.direction, "right");
});

test("座標に小さな乱れがあっても曲線半径を近似できる", () => {
  const points = circlePoints(
    400,
    [-20, -12, -5, 0, 7, 14, 20],
    [0.3, -0.4, 0.3, 0, 0.5, -0.3, 0.2],
  );

  const result = fitPlanarCurvature(points);

  if (result.kind !== "curve") {
    assert.fail();
  }

  assert.ok(Math.abs(result.radiusM - 400) < 12);
  assert.ok(result.error.rmsM < 0.75);
});

test("小さな座標誤差を含む直線を急曲線にしない", () => {
  const points = [
    0, 0.2, -0.3, 0.1, -0.4, 0.2, 0,
  ].map((yM, i) => ({
    xM: i * 40,
    yM,
  }));

  const result = fitPlanarCurvature(points);

  assert.equal(result.kind, "straight");
  assert.equal(result.curvaturePerM, 0);
});

test("大きな外れ点を無条件で曲線として採用しない", () => {
  const result = fitPlanarCurvature(circlePoints(
    400,
    [-20, -12, -5, 0, 7, 14, 20],
    [0, 0, 0, 15, 0, 0, 0],
  ));

  assert.equal(result.kind, "unavailable");
});

test("異なる線形が混在する場合は単一円近似を拒否する", () => {
  const points = [
    { xM: 0, yM: 0 },
    { xM: 40, yM: 10 },
    { xM: 80, yM: 30 },
    { xM: 120, yM: 30 },
    { xM: 160, yM: 10 },
    { xM: 200, yM: 0 },
    { xM: 240, yM: -5 },
  ];

  const result = fitPlanarCurvature(points);

  if (result.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(result.reason, "mixed-geometry");
});

test("折返しを含む座標列を曲線として扱わない", () => {
  const points = [0, 40, 80, 40, 120].map((xM) => ({
    xM,
    yM: 0,
  }));

  const result = fitPlanarCurvature(points);

  if (result.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(result.reason, "reversal");
});

test("点数不足は直線ではなく算出不能になる", () => {
  const result = fitPlanarCurvature(
    circlePoints(400, [-10, 0, 10]),
  );

  if (result.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(result.reason, "insufficient-points");
});

test("元の座標点の間隔が大きすぎる場合は算出しない", () => {
  const points = [0, 50, 100, 300, 350].map((xM) => ({
    xM,
    yM: 0,
  }));

  const result = fitPlanarCurvature(points);

  if (result.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(result.reason, "sparse-points");
});

test("元の座標列の内部点と距離窓を維持する", () => {
  const geometry = straightGeometry([
    0, 50, 100, 150, 200, 250, 300,
  ]);

  const samples = sampleFittedCurvature(geometry);

  const sample = samples.find(
    (entry) => entry.coordinateIndex === 3,
  );

  assert.equal(samples.length, geometry.coordinates.length - 2);
  assert.ok(sample);
  assert.equal(sample.offsetM, 150);
  assert.equal(sample.windowStartM, 0);
  assert.equal(sample.windowEndM, 300);
  assert.equal(sample.pointCount, 7);
  assert.equal(sample.fit.kind, "straight");
});

test("局所窓の片側が不足する場合は算出しない", () => {
  const geometry = straightGeometry([
    0, 5, 30, 60, 90, 120,
  ]);

  const sample = sampleFittedCurvature(geometry)[0];

  if (sample.fit.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(sample.fit.reason, "insufficient-coverage");
});