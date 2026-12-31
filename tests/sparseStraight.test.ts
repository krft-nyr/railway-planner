import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeSparseStraightSections,
} from "../src/domain/railway/sparseStraight.js";
import type {
  RailwayGeometry,
} from "../src/domain/railway/geometry.js";
import type {
  Coordinate,
} from "../src/domain/railway/types.js";

function geometryFromPoints(
  points: readonly (readonly [number, number])[],
): RailwayGeometry {
  const offsets = [0];
  const scale = 180 / (Math.PI * 6371008.8);

  for (let i = 1; i < points.length; i++) {
    offsets.push(
      offsets[i - 1] + Math.hypot(
        points[i][0] - points[i - 1][0],
        points[i][1] - points[i - 1][1],
      ),
    );
  }

  return {
    coordinates: points.map(
      ([x, y]): Coordinate => [x * scale, y * scale],
    ),
    cumulativeDistancesM: offsets,
    lengthM: offsets.at(-1)!,
  };
}

function straightGeometry(
  xs: readonly number[],
): RailwayGeometry {
  return geometryFromPoints(
    xs.map((x) => [x, 0] as const),
  );
}

test("前後の線形が一致する疎な区間を直線候補とする", () => {
  const geometry = straightGeometry([
    0, 50, 100, 400, 450, 500,
  ]);

  const results = analyzeSparseStraightSections(geometry);

  assert.equal(results.length, 1);

  const section = results[0];

  if (section.kind !== "straight-candidate") {
    assert.fail();
  }

  assert.equal(section.startOffsetM, 100);
  assert.equal(section.endOffsetM, 400);
  assert.equal(section.lengthM, 300);
  assert.equal(section.startEvidence.coordinateIndex, 1);
  assert.equal(section.endEvidence.coordinateIndex, 4);

  assert.ok(
    section.startEvidence.headingDeviationDeg < 0.000001,
  );

  assert.ok(
    section.endEvidence.headingDeviationDeg < 0.000001,
  );
});

test("短い近接点しかない場合は必要距離に達するまで確認する", () => {
  const geometry = straightGeometry([
    0, 70, 95, 100, 400, 410, 430, 450,
  ]);

  const section =
    analyzeSparseStraightSections(geometry)[0];

  if (section.kind !== "straight-candidate") {
    assert.fail();
  }

  assert.equal(section.startEvidence.pointCount, 2);
  assert.equal(section.endEvidence.pointCount, 2);
});

test("片側の線形が弦から外れる場合は候補にしない", () => {
  const geometry = geometryFromPoints([
    [0, 10],
    [50, 10],
    [100, 0],
    [400, 0],
    [450, 0],
  ]);

  const section =
    analyzeSparseStraightSections(geometry)[0];

  if (section.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(section.reason, "lateral-mismatch");
  assert.equal(section.side, "start");
});

test("方向のずれが許容角度を超えると候補にしない", () => {
  const geometry = geometryFromPoints([
    [0, 0],
    [70, 1.3],
    [100, 0],
    [400, 0],
    [450, 0],
  ]);

  const section =
    analyzeSparseStraightSections(geometry)[0];

  if (section.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(section.reason, "heading-mismatch");
});

test("折返しを含む区間は直線候補にしない", () => {
  const geometry = straightGeometry([
    0, 50, 100, 400, 380, 450,
  ]);

  const section =
    analyzeSparseStraightSections(geometry)[0];

  if (section.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(section.reason, "direction-mismatch");
  assert.equal(section.side, "end");
});

test("Segment端部では片側の裏付けがなければ算出不能とする", () => {
  const section = analyzeSparseStraightSections(
    straightGeometry([0, 300, 350]),
  )[0];

  if (section.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(section.reason, "insufficient-support");
  assert.equal(section.side, "start");
});

test("最大許容距離を超える区間は候補にしない", () => {
  const section = analyzeSparseStraightSections(
    straightGeometry([0, 50, 3050, 3100]),
  )[0];

  if (section.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(section.reason, "gap-too-long");
});

test("前後の線形が遠すぎる場合は候補にしない", () => {
  const sections = analyzeSparseStraightSections(
    straightGeometry([0, 600, 900, 950]),
  );

  const section = sections.find(
    (entry) => entry.startOffsetM === 600,
  );

  assert.ok(section);

  if (section.kind !== "unavailable") {
    assert.fail();
  }

  assert.equal(section.reason, "insufficient-support");
  assert.equal(section.side, "start");
});

test("線形を反転しても候補区間の長さは変わらない", () => {
  const forward = analyzeSparseStraightSections(
    straightGeometry([0, 50, 100, 400, 450, 500]),
  )[0];

  const reverse = analyzeSparseStraightSections(
    straightGeometry([500, 450, 400, 100, 50, 0]),
  )[0];

  assert.equal(forward.kind, "straight-candidate");
  assert.equal(reverse.kind, "straight-candidate");
  assert.equal(forward.lengthM, reverse.lengthM);
});

test("密な線形からは疎な区間を抽出しない", () => {
  const geometry = straightGeometry([
    0, 50, 100, 150, 200,
  ]);

  assert.deepEqual(
    analyzeSparseStraightSections(geometry),
    [],
  );
});