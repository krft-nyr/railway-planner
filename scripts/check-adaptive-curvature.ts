import { readFileSync } from "node:fs";
import { buildNetwork } from "../src/domain/railway/network.js";
import {
  sampleFittedCurvature,
} from "../src/domain/railway/curvatureFit.js";
import {
  sampleAdaptiveCurvature,
} from "../src/domain/railway/adaptiveCurvature.js";
import type {
  RailwayEditState,
} from "../src/domain/railway/types.js";

const path = process.argv[2] ?? "data/logical/sakhalin-core.json";

const data = JSON.parse(
  readFileSync(path, "utf8"),
) as RailwayEditState;

const index = buildNetwork(data.network);

for (const line of data.network.lines) {
  const counts: Record<string, number> = {};
  const agreements: Record<string, number> = {};
  const windows: Record<string, number> = {};
  const radii: number[] = [];

  let totalSamples = 0;
  let fixedSuccess = 0;
  let adaptiveSuccess = 0;

  for (const reference of line.segments) {
    const segment = index.segments.get(reference.segmentId)!;

    const fixed = sampleFittedCurvature(segment.geometry);
    const adaptive = sampleAdaptiveCurvature(segment.geometry);

    totalSamples += adaptive.length;

    fixedSuccess += fixed.filter(
      (sample) => sample.fit.kind !== "unavailable",
    ).length;

    for (const sample of adaptive) {
      const fit = sample.fit;

      const key = fit.kind === "unavailable"
        ? fit.reason
        : fit.kind;

      counts[key] = (counts[key] ?? 0) + 1;

      agreements[sample.agreement] =
        (agreements[sample.agreement] ?? 0) + 1;

      if (fit.kind === "unavailable") {
        continue;
      }

      adaptiveSuccess++;

      const window = `±${sample.halfWindowM}m`;
      windows[window] = (windows[window] ?? 0) + 1;

      if (fit.kind === "curve") {
        radii.push(fit.radiusM);
      }
    }
  }

  console.log(`\n===== ${line.name} =====`);

  console.log("===== Coverage =====");

  console.table({
    totalSamples,
    fixedSuccess,
    adaptiveSuccess,
    improvedSamples: adaptiveSuccess - fixedSuccess,
    fixedCoverage: totalSamples > 0
      ? `${(fixedSuccess / totalSamples * 100).toFixed(2)}%`
      : "N/A",
    adaptiveCoverage: totalSamples > 0
      ? `${(adaptiveSuccess / totalSamples * 100).toFixed(2)}%`
      : "N/A",
  });

  console.log("===== Fit results =====");
  console.table(counts);

  console.log("===== Window agreement =====");
  console.table(agreements);

  console.log("===== Selected windows =====");
  console.table(windows);

  radii.sort((a, b) => a - b);

  if (radii.length > 0) {
    console.log({
      curveSamples: radii.length,
      minRadiusM: radii[0].toFixed(2),
      medianRadiusM: radii[Math.floor(radii.length / 2)].toFixed(2),
      maxRadiusM: radii.at(-1)!.toFixed(2),
    });
  }
}