import { readFileSync } from "node:fs";
import { buildNetwork } from "../src/domain/railway/network.js";
import { createGeometry } from "../src/domain/railway/geometry.js";
import {
  analyzeSparseStraightSections,
} from "../src/domain/railway/sparseStraight.js";
import type {
  RailwayEditState,
} from "../src/domain/railway/types.js";

const path =
  process.argv[2] ?? "data/logical/sakhalin-core.json";

const data = JSON.parse(
  readFileSync(path, "utf8"),
) as RailwayEditState;

const index = buildNetwork(data.network);

for (const line of data.network.lines) {
  const stats = new Map<
    string,
    { count: number; lengthM: number }
  >();

  let totalLengthM = 0;
  let sparseLengthM = 0;
  let candidateLengthM = 0;
  let longestCandidateM = 0;
  let candidateCount = 0;

  for (const reference of line.segments) {
    const segment = index.segments.get(
      reference.segmentId,
    )!;

    const geometry = reference.reversed
      ? createGeometry(
          [...segment.geometry.coordinates].reverse(),
        )
      : segment.geometry;

    totalLengthM += geometry.lengthM;

    const sections =
      analyzeSparseStraightSections(geometry);

    for (const section of sections) {
      sparseLengthM += section.lengthM;

      const key = section.kind === "unavailable"
        ? section.reason
        : section.kind;

      const entry = stats.get(key) ?? {
        count: 0,
        lengthM: 0,
      };

      entry.count++;
      entry.lengthM += section.lengthM;

      stats.set(key, entry);

      if (section.kind !== "straight-candidate") {
        continue;
      }

      candidateCount++;
      candidateLengthM += section.lengthM;

      longestCandidateM = Math.max(
        longestCandidateM,
        section.lengthM,
      );
    }
  }

  console.log(`\n===== ${line.name} =====`);

  console.log("===== Sparse section coverage =====");

  console.table({
    totalLengthKm: (totalLengthM / 1000).toFixed(3),
    sparseLengthKm: (sparseLengthM / 1000).toFixed(3),
    candidateCount,
    candidateLengthKm: (candidateLengthM / 1000).toFixed(3),
    unavailableLengthKm: (
      (sparseLengthM - candidateLengthM) / 1000
    ).toFixed(3),
    longestCandidateM: longestCandidateM.toFixed(2),
    sparseCoverage: sparseLengthM > 0
      ? `${(candidateLengthM / sparseLengthM * 100).toFixed(2)}%`
      : "N/A",
  });

  console.log("===== Detection results =====");

  console.table(
    [...stats.entries()].map(([kind, entry]) => ({
      kind,
      count: entry.count,
      lengthKm: (entry.lengthM / 1000).toFixed(3),
    })),
  );
}