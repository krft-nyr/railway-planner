import { readFileSync } from "node:fs";
import { buildNetwork } from "../src/domain/railway/network.js";
import {
  sampleFittedCurvature,
} from "../src/domain/railway/curvatureFit.js";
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
  const radii: number[] = [];

  for (const reference of line.segments) {
    const segment = index.segments.get(reference.segmentId)!;
    const samples = sampleFittedCurvature(segment.geometry);

    for (const sample of samples) {
      const fit = sample.fit;

      const key = fit.kind === "unavailable"
        ? fit.reason
        : fit.kind;

      counts[key] = (counts[key] ?? 0) + 1;

      if (fit.kind === "curve") {
        radii.push(fit.radiusM);
      }
    }
  }

  radii.sort((a, b) => a - b);

  console.log(`\n===== ${line.name} =====`);
  console.table(counts);

  if (radii.length > 0) {
    console.log({
      curveSamples: radii.length,
      minRadiusM: radii[0].toFixed(2),
      medianRadiusM: radii[Math.floor(radii.length / 2)].toFixed(2),
      maxRadiusM: radii.at(-1)!.toFixed(2),
    });
  }
}