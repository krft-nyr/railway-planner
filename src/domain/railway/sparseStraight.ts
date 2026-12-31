import { projectToLocalMeters } from "./curvature.js";
import type { RailwayGeometry } from "./geometry.js";

export interface SparseStraightOptions {
  minGapM: number;
  maxGapM: number;
  minSupportM: number;
  maxSupportM: number;
  maxHeadingDeviationDeg: number;
  maxLateralDeviationM: number;
}

export const DEFAULT_SPARSE_STRAIGHT_OPTIONS:
  Readonly<SparseStraightOptions> = {
    minGapM: 150,
    maxGapM: 2000,
    minSupportM: 30,
    maxSupportM: 500,
    maxHeadingDeviationDeg: 2,
    maxLateralDeviationM: 1.5,
  };

export interface StraightSupport {
  coordinateIndex: number;
  offsetM: number;
  pointCount: number;
  supportM: number;
  headingDeviationDeg: number;
  maxLateralDeviationM: number;
}

type SupportFailure =
  | "insufficient-support"
  | "projection-range"
  | "direction-mismatch"
  | "lateral-mismatch"
  | "heading-mismatch";

type SupportResult =
  | {
      ok: true;
      evidence: StraightSupport;
    }
  | {
      ok: false;
      reason: SupportFailure;
    };

interface SparseSectionBase {
  startCoordinateIndex: number;
  endCoordinateIndex: number;
  startOffsetM: number;
  endOffsetM: number;
  lengthM: number;
}

export type SparseStraightSection = SparseSectionBase & (
  | {
      kind: "straight-candidate";
      startEvidence: StraightSupport;
      endEvidence: StraightSupport;
    }
  | {
      kind: "unavailable";
      reason: SupportFailure | "gap-too-long";
      side: "start" | "end" | null;
    }
);

function resolveOptions(
  overrides: Partial<SparseStraightOptions>,
): SparseStraightOptions {
  const options = {
    ...DEFAULT_SPARSE_STRAIGHT_OPTIONS,
    ...overrides,
  };

  if (
    Object.values(options).some(
      (value) => !Number.isFinite(value) || value <= 0,
    ) ||
    options.minGapM > options.maxGapM ||
    options.minSupportM > options.maxSupportM ||
    options.maxGapM > 10_000 ||
    options.maxSupportM > 10_000 ||
    options.maxHeadingDeviationDeg >= 90
  ) {
    throw new Error("Invalid sparse straight options.");
  }

  return options;
}

/**
 * 区間端点から外側へ辿り、弦の延長方向と一致するか調べる。
 */
function checkSupport(
  geometry: RailwayGeometry,
  endpointIndex: number,
  otherEndpointIndex: number,
  step: -1 | 1,
  options: SparseStraightOptions,
): SupportResult {
  const {
    coordinates,
    cumulativeDistancesM: offsets,
  } = geometry;

  const origin = coordinates[endpointIndex];

  const towardGap = projectToLocalMeters(
    origin,
    coordinates[otherEndpointIndex],
  );

  if (towardGap === null) {
    return {
      ok: false,
      reason: "projection-range",
    };
  }

  const chordM = Math.hypot(
    towardGap.xM,
    towardGap.yM,
  );

  if (chordM < 0.1) {
    return {
      ok: false,
      reason: "direction-mismatch",
    };
  }

  // 外側へ延長した弦を正方向とする。
  const ux = -towardGap.xM / chordM;
  const uy = -towardGap.yM / chordM;

  let pointCount = 0;
  let previousProgress = 0;
  let maxLateralDeviationM = 0;

  for (
    let i = endpointIndex + step;
    i >= 0 && i < coordinates.length;
    i += step
  ) {
    const distanceAlongM = Math.abs(
      offsets[i] - offsets[endpointIndex],
    );

    if (distanceAlongM > options.maxSupportM) {
      break;
    }

    const point = projectToLocalMeters(
      origin,
      coordinates[i],
    );

    if (point === null) {
      return {
        ok: false,
        reason: "projection-range",
      };
    }

    pointCount++;

    const progress =
      point.xM * ux + point.yM * uy;

    const lateralM = Math.abs(
      point.xM * uy - point.yM * ux,
    );

    if (progress < previousProgress - 0.1) {
      return {
        ok: false,
        reason: "direction-mismatch",
      };
    }

    previousProgress = Math.max(
      previousProgress,
      progress,
    );

    maxLateralDeviationM = Math.max(
      maxLateralDeviationM,
      lateralM,
    );

    if (
      maxLateralDeviationM >
      options.maxLateralDeviationM
    ) {
      return {
        ok: false,
        reason: "lateral-mismatch",
      };
    }

    if (progress + 1e-6 < options.minSupportM) {
      continue;
    }

    const headingDeviationDeg =
      Math.atan2(lateralM, progress) * 180 / Math.PI;

    if (
      headingDeviationDeg >
      options.maxHeadingDeviationDeg
    ) {
      return {
        ok: false,
        reason: "heading-mismatch",
      };
    }

    return {
      ok: true,
      evidence: {
        coordinateIndex: i,
        offsetM: offsets[i],
        pointCount,
        supportM: progress,
        headingDeviationDeg,
        maxLateralDeviationM,
      },
    };
  }

  return {
    ok: false,
    reason: "insufficient-support",
  };
}

/**
 * 疎な元座標間の線形を検査する。
 * 両側の裏付けが得られた場合のみ直線候補とする。
 */
export function analyzeSparseStraightSections(
  geometry: RailwayGeometry,
  overrides: Partial<SparseStraightOptions> = {},
): SparseStraightSection[] {
  const options = resolveOptions(overrides);

  const {
    coordinates,
    cumulativeDistancesM: offsets,
  } = geometry;

  const sections: SparseStraightSection[] = [];

  for (let i = 0; i < coordinates.length - 1; i++) {
    const lengthM = offsets[i + 1] - offsets[i];

    if (lengthM < options.minGapM) {
      continue;
    }

    const section: SparseSectionBase = {
      startCoordinateIndex: i,
      endCoordinateIndex: i + 1,
      startOffsetM: offsets[i],
      endOffsetM: offsets[i + 1],
      lengthM,
    };

    if (lengthM > options.maxGapM) {
      sections.push({
        ...section,
        kind: "unavailable",
        reason: "gap-too-long",
        side: null,
      });

      continue;
    }

    const start = checkSupport(
      geometry,
      i,
      i + 1,
      -1,
      options,
    );

    if (!start.ok) {
      sections.push({
        ...section,
        kind: "unavailable",
        reason: start.reason,
        side: "start",
      });

      continue;
    }

    const end = checkSupport(
      geometry,
      i + 1,
      i,
      1,
      options,
    );

    if (!end.ok) {
      sections.push({
        ...section,
        kind: "unavailable",
        reason: end.reason,
        side: "end",
      });

      continue;
    }

    sections.push({
      ...section,
      kind: "straight-candidate",
      startEvidence: start.evidence,
      endEvidence: end.evidence,
    });
  }

  return sections;
}