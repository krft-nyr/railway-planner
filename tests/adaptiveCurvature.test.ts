import assert from "node:assert/strict";
import test from "node:test";
import {
  sampleAdaptiveCurvature,
} from "../src/domain/railway/adaptiveCurvature.js";
import type {
  RailwayGeometry,
} from "../src/domain/railway/geometry.js";
import type {
  LocalMeterCoordinate,
} from "../src/domain/railway/curvature.js";

function geometryFromPoints(
  points: readonly LocalMeterCoordinate[],
): RailwayGeometry {
  const offsets = [0];

  for (let i = 1; i < points.length; i++) {
    offsets.push(
      offsets[i - 1] + Math.hypot(
        points[i].xM - points[i - 1].xM,
        points[i].yM - points[i - 1].yM,
      ),
    );
  }

  const metresToDegrees = 180 / (Math.PI * 6371008.8);

  return {
    coordinates: points.map(
      (point): [number, number] => [
        point.xM * metresToDegrees,
        point.yM * metresToDegrees,
      ],
    ),
    cumulativeDistancesM: offsets,
    lengthM: offsets.at(-1)!,
  };
}

function straightGeometry(
  offsets: readonly number[],
): RailwayGeometry {
  return geometryFromPoints(
    offsets.map((xM) => ({ xM, yM: 0 })),
  );
}

function circlePoint(
  radiusM: number,
  degrees: number,
): LocalMeterCoordinate {
  const angle = degrees * Math.PI / 180;

  return {
    xM: radiusM * Math.sin(angle),
    yM: radiusM * (1 - Math.cos(angle)),
  };
}

function middleSample(
  geometry: RailwayGeometry,
  halfWindowsM: readonly number[],
) {
  const middleIndex = Math.floor(
    geometry.coordinates.length / 2,
  );

  const sample = sampleAdaptiveCurvature(
    geometry,
    { halfWindowsM },
  ).find(
    (entry) => entry.coordinateIndex === middleIndex,
  );

  assert.ok(sample);

  return sample;
}

test("小さい窓で点数が足りない場合は広い窓を採用する", () => {
  const geometry = straightGeometry([
    0, 70, 140, 210, 280, 350, 420,
  ]);

  const sample = middleSample(geometry, [60, 150]);

  assert.equal(sample.fit.kind, "straight");
  assert.equal(sample.halfWindowM, 150);
  assert.equal(sample.agreement, "single");
  assert.equal(sample.attempts[0].fit.kind, "unavailable");
});

test("同一座標列を使う複数の窓は1候補にまとめる", () => {
  const geometry = straightGeometry([
    0, 70, 140, 210, 280,
  ]);

  const sample = middleSample(
    geometry,
    [200, 150, 180, 150],
  );

  assert.equal(sample.fit.kind, "straight");
  assert.equal(sample.halfWindowM, 150);
  assert.equal(sample.attempts.length, 1);
  assert.equal(sample.validWindowCount, 1);
  assert.equal(sample.agreement, "single");
});

test("複数窓で同じ曲線が得られる場合は狭い窓を採用する", () => {
  const points = Array.from(
    { length: 17 },
    (_, i) => circlePoint(400, (i - 8) * 5),
  );

  const sample = middleSample(
    geometryFromPoints(points),
    [100, 200],
  );

  if (sample.fit.kind !== "curve") {
    assert.fail();
  }

  assert.equal(sample.halfWindowM, 100);
  assert.equal(sample.agreement, "consistent");
  assert.ok(Math.abs(sample.fit.radiusM - 400) < 0.01);

  const reversed = middleSample(
    geometryFromPoints([...points].reverse()),
    [100, 200],
  );

  if (reversed.fit.kind !== "curve") {
    assert.fail();
  }

  assert.ok(
    Math.abs(sample.fit.radiusM - reversed.fit.radiusM) < 0.01,
  );

  assert.equal(reversed.fit.direction, "right");
});

test("広い窓に直線と曲線が混在しても狭い窓の曲線を採用する", () => {
  const arc = Array.from(
    { length: 9 },
    (_, i) => circlePoint(400, (i - 4) * 5),
  );

  const theta = 20 * Math.PI / 180;
  const first = arc[0];
  const last = arc.at(-1)!;

  const points = [
    ...[180, 120, 60].map((d) => ({
      xM: first.xM - d * Math.cos(theta),
      yM: first.yM + d * Math.sin(theta),
    })),
    ...arc,
    ...[60, 120, 180].map((d) => ({
      xM: last.xM + d * Math.cos(theta),
      yM: last.yM + d * Math.sin(theta),
    })),
  ];

  const sample = middleSample(
    geometryFromPoints(points),
    [100, 300],
  );

  if (sample.fit.kind !== "curve") {
    assert.fail();
  }

  assert.equal(sample.halfWindowM, 100);
  assert.equal(sample.agreement, "single");

  assert.equal(
    sample.attempts.at(-1)?.fit.kind,
    "unavailable",
  );

  assert.ok(Math.abs(sample.fit.radiusM - 400) < 0.01);
});

test("狭い窓の直線判定と広い窓の曲線判定が食い違えば記録する", () => {
  const points = Array.from(
    { length: 25 },
    (_, i) => circlePoint(4000, (i - 12) * 0.5),
  );

  const sample = middleSample(
    geometryFromPoints(points),
    [80, 400],
  );

  assert.equal(sample.attempts[0].fit.kind, "straight");
  assert.equal(sample.fit.kind, "curve");
  assert.equal(sample.halfWindowM, 400);
  assert.equal(sample.agreement, "conflicting");
});

test("全ての窓で点数不足なら算出不能を維持する", () => {
  const sample = middleSample(
    straightGeometry([0, 200, 400]),
    [60, 200, 400],
  );

  assert.equal(sample.fit.kind, "unavailable");
  assert.equal(sample.agreement, "none");
  assert.equal(sample.validWindowCount, 0);
});

test("不正な解析窓や一致率設定を拒否する", () => {
  const geometry = straightGeometry([0, 50, 100]);

  assert.throws(() =>
    sampleAdaptiveCurvature(geometry, {
      halfWindowsM: [],
    }),
  );

  assert.throws(() =>
    sampleAdaptiveCurvature(geometry, {
      halfWindowsM: [-100],
    }),
  );

  assert.throws(() =>
    sampleAdaptiveCurvature(geometry, {
      radiusRatioLimit: 0.9,
    }),
  );
});