import { readFileSync } from "node:fs";
import { buildNetwork } from "../src/domain/railway/network.js";
import { sampleAdaptiveCurvature } from "../src/domain/railway/adaptiveCurvature.js";
import { collectCircularCurveSections } from "../src/domain/railway/curveSections.js";
import type { CircularCurveSection } from "../src/domain/railway/curveSections.js";
import type { RailwayEditState } from "../src/domain/railway/types.js";

const path = process.argv[2] ?? "data/logical/sakhalin-core.json";

const data = JSON.parse(
  readFileSync(path, "utf8"),
) as RailwayEditState;

const index = buildNetwork(data.network);

const cache = new Map<string, CircularCurveSection[]>();

for (const line of data.network.lines) {
  const sections: CircularCurveSection[] = [];
  let totalLengthM = 0;

  for (const reference of line.segments) {
    const segment = index.segments.get(reference.segmentId)!;

    totalLengthM += segment.geometry.lengthM;

    let segmentSections = cache.get(reference.segmentId);

    if (!segmentSections) {
      const samples = sampleAdaptiveCurvature(segment.geometry);
      segmentSections = collectCircularCurveSections(samples);
      cache.set(reference.segmentId, segmentSections);
    }

    sections.push(...segmentSections);
  }

  const curveLengthM = sections.reduce(
    (sum, section) => sum + section.lengthM,
    0,
  );

  const radii = sections.map(
    (section) => section.radiusM,
  ).sort((a, b) => a - b);

  const longestCurveM = sections.reduce(
    (max, section) => Math.max(max, section.lengthM),
    0,
  );

  console.log(`\n===== ${line.name} =====`);
  console.log("===== Circular curve sections =====");

  console.table({
    totalLengthKm: (totalLengthM / 1000).toFixed(3),
    sectionCount: sections.length,
    curveLengthKm: (curveLengthM / 1000).toFixed(3),
    coverage: totalLengthM > 0
      ? `${(curveLengthM / totalLengthM * 100).toFixed(2)}%`
      : "N/A",
    longestCurveM: longestCurveM.toFixed(2),
    minRadiusM: radii[0]?.toFixed(2) ?? "N/A",
    medianRadiusM: radii[Math.floor(radii.length / 2)]?.toFixed(2) ?? "N/A",
    maxRadiusM: radii.at(-1)?.toFixed(2) ?? "N/A",
    acceptedSamples: sections.reduce(
      (sum, section) => sum + section.sampleCount,
      0,
    ),
    consistentSamples: sections.reduce(
      (sum, section) => sum + section.consistentSampleCount,
      0,
    ),
  });

  console.log("===== Smallest radius sections =====");

  console.table(
    [...sections]
      .sort((a, b) => a.radiusM - b.radiusM)
      .slice(0, 10)
      .map((section) => ({
        direction: section.direction,
        radiusM: section.radiusM.toFixed(2),
        lengthM: section.lengthM.toFixed(2),
        minRadiusM: section.minEstimatedRadiusM.toFixed(2),
        maxRadiusM: section.maxEstimatedRadiusM.toFixed(2),
        samples: section.sampleCount,
        consistent: section.consistentSampleCount,
      })),
  );
}