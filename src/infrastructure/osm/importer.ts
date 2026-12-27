import { distance } from "@turf/turf";

import {
  buildNetwork,
} from "../../domain/railway/network.js";

import {
  findSnapCandidates,
} from "../../domain/railway/anchor.js";

import {
  validateEditState,
} from "../../domain/railway/editing/state.js";

import {
  extractRepresentativeLine,
} from "./representative.js";

import {
  buildLogicalNetwork,
} from "./logicalNetwork.js";

import type {
  RailwayStation,
  RailwayAnchor,
  SegmentId,
} from "../../domain/railway/types.js";

import type {
  RailwayNetworkIndex,
} from "../../domain/railway/network.js";

import type {
  RailwaySnapResult,
} from "../../domain/railway/anchor.js";

import type {
  OsmDataset,
  OsmImportConfig,
  OsmImportDiagnostic,
  OsmImportResult,
  OsmStation,
  RepresentativeLine,
} from "./types.js";

function stationName(
  station: OsmStation,
): string {
  const tags = station.tags;

  return (
    tags["old_name:ja"] ||
    tags["name:ja"] ||
    tags.name ||
    tags.old_name ||
    tags.ref ||
    `OSM Station ${station.id}`
  );
}

/**
 * 同一分岐点付近にあるスナップ候補か判定する。
 *
 * 同一Nodeに接続されているSegment同士だけを
 * 同一地点として扱う。
 */
function isSameJunction(
  index: RailwayNetworkIndex,
  a: RailwaySnapResult,
  b: RailwaySnapResult,
  toleranceM: number,
): boolean {
  if (
    a.anchor.type === "node" &&
    b.anchor.type === "node" &&
    a.anchor.nodeId === b.anchor.nodeId
  ) {
    return true;
  }

  const segmentA = index.segments.get(
    a.segmentId,
  )!.segment;

  const segmentB = index.segments.get(
    b.segmentId,
  )!.segment;

  const endpointsA = [
    segmentA.startNodeId,
    segmentA.endNodeId,
  ];

  const endpointsB = [
    segmentB.startNodeId,
    segmentB.endNodeId,
  ];

  for (const nodeId of endpointsA) {
    if (!endpointsB.includes(nodeId)) {
      continue;
    }

    const coordinate = index.nodes.get(
      nodeId,
    )!.coordinate;

    const distanceA = distance(
      a.coordinate,
      coordinate,
      { units: "meters" },
    );

    const distanceB = distance(
      b.coordinate,
      coordinate,
      { units: "meters" },
    );

    if (
      distanceA <= toleranceM &&
      distanceB <= toleranceM
    ) {
      return true;
    }
  }

  return false;
}

/**
 * 名前が同一で、同じ線路上の近接した駅は
 * 重複候補として扱う。
 */
function anchorsAreNear(
  a: RailwayAnchor,
  b: RailwayAnchor,
): boolean {
  if (
    a.type === "node" &&
    b.type === "node"
  ) {
    return a.nodeId === b.nodeId;
  }

  if (
    a.type === "segment" &&
    b.type === "segment"
  ) {
    return (
      a.segmentId === b.segmentId &&
      Math.abs(a.offsetM - b.offsetM) <= 30
    );
  }

  return false;
}

function importStations(
  index: RailwayNetworkIndex,
  dataset: OsmDataset,
  config: OsmImportConfig,
  diagnostics: OsmImportDiagnostic[],
): RailwayStation[] {
  const stations: RailwayStation[] = [];

  let outsideCount = 0;
  let ambiguousCount = 0;
  let duplicateCount = 0;

  for (const rawStation of dataset.stations) {
    const name = stationName(rawStation);

    const overrideLineId =
      config.stationLineOverrides?.[
        String(rawStation.id)
      ];

    let allowedSegments:
      | ReadonlySet<SegmentId>
      | undefined;

    // 所属路線が明示されている駅は
    // 指定された路線上にのみスナップする。

    if (overrideLineId) {
      const line = index.lines.get(
        overrideLineId,
      );

      if (!line) {
        diagnostics.push({
          level: "error",

          code: "STATION_OVERRIDE_LINE_NOT_FOUND",

          message:
            `Unknown line: ${overrideLineId}`,

          details: {
            stationId: rawStation.id,
            stationName: name,
          },
        });

        continue;
      }

      allowedSegments = new Set(
        line.segments.map(
          (segment) => segment.segmentId,
        ),
      );
    }

    const candidates = findSnapCandidates(
      index,

      rawStation.coordinate,

      config.stationMaxDistanceM,

      allowedSegments,
    );

    const best = candidates[0];

    if (!best) {
      outsideCount++;

      if (overrideLineId) {
        diagnostics.push({
          level: "warning",

          code: "STATION_OVERRIDE_OUT_OF_RANGE",

          message:
            "Station is outside the specified line.",

          details: {
            stationId: rawStation.id,
            stationName: name,
            lineId: overrideLineId,
          },
        });
      }

      continue;
    }

    const ambiguous = candidates
      .slice(1)
      .filter(
        (candidate) =>
          candidate.distanceM -
            best.distanceM <=
            config.stationAmbiguityM &&
          !isSameJunction(
            index,
            best,
            candidate,
            config.stationAmbiguityM,
          ),
      );

    if (ambiguous.length > 0) {
      ambiguousCount++;

      diagnostics.push({
        level: "warning",

        code: "AMBIGUOUS_STATION",

        message:
          "Station has multiple plausible anchors.",

        details: {
          stationId: rawStation.id,

          stationName: name,

          coordinate: rawStation.coordinate,

          candidates: [
            best,
            ...ambiguous,
          ].map((candidate) => ({
            segmentId: candidate.segmentId,

            distanceM: candidate.distanceM,

            anchor: candidate.anchor,
          })),
        },
      });

      continue;
    }

    const duplicate = stations.find(
      (station) =>
        station.name === name &&
        anchorsAreNear(
          station.anchor,
          best.anchor,
        ),
    );

    if (duplicate) {
      duplicateCount++;

      diagnostics.push({
        level: "info",

        code: "DUPLICATE_STATION",

        message:
          "Nearby station with the same name already exists.",

        details: {
          stationId: rawStation.id,

          stationName: name,

          existingStationId: duplicate.id,
        },
      });

      continue;
    }

    stations.push({
      id: `osm-station:${rawStation.id}`,

      name,

      anchor: best.anchor,

      placement: "existing",
    });
  }

  diagnostics.push({
    level: "info",

    code: "STATION_IMPORT_SUMMARY",

    message: "Station import completed.",

    details: {
      totalOsmStations: dataset.stations.length,
      importedStations: stations.length,
      outsideCount,
      ambiguousCount,
      duplicateCount,
    },
  });

  return stations;
}

/**
 * OSMデータから論理鉄道ネットワークを生成する。
 */
export function importOsm(
  dataset: OsmDataset,
  config: OsmImportConfig,
): OsmImportResult {
  if (
    !Number.isFinite(config.stationMaxDistanceM) ||
    config.stationMaxDistanceM < 0 ||
    !Number.isFinite(config.stationAmbiguityM) ||
    config.stationAmbiguityM < 0
  ) {
    throw new Error(
      "Invalid station import distance settings.",
    );
  }

  const diagnostics: OsmImportDiagnostic[] = [];

  const representatives: RepresentativeLine[] = [];

  const lineIds = new Set<string>();

  for (const line of config.lines) {
    if (!line.id || lineIds.has(line.id)) {
      throw new Error(
        `Invalid or duplicate line ID: ${line.id}`,
      );
    }

    lineIds.add(line.id);

    const representative =
      extractRepresentativeLine(
        dataset,
        line,
        diagnostics,
      );

    if (representative) {
      representatives.push(representative);
    }
  }

  if (
    dataset.missingRelationIds.length > 0 ||
    dataset.missingWayIds.length > 0 ||
    dataset.invalidWayIds.length > 0
  ) {
    diagnostics.push({
      level: "warning",

      code: "INCOMPLETE_OSM_DATA",

      message:
        "Some requested OSM elements are missing or invalid.",

      details: {
        missingRelationIds:
          dataset.missingRelationIds,

        missingWayIds:
          dataset.missingWayIds,

        invalidWayIds:
          dataset.invalidWayIds,
      },
    });
  }

  for (const relation of dataset.relations) {
    if (relation.childRelationIds.length > 0) {
      diagnostics.push({
        level: "warning",

        code: "NESTED_RELATION_NOT_EXPANDED",

        message:
          "Nested relations are not expanded.",

        details: {
          relationId: relation.id,

          childRelationIds:
            relation.childRelationIds,
        },
      });
    }
  }

  const network = buildLogicalNetwork(
    representatives,
  );

  const index = buildNetwork(network);

  const stations = importStations(
    index,
    dataset,
    config,
    diagnostics,
  );

  const state = {
    network,
    stations,
  };

  validateEditState(state);

  diagnostics.push({
    level: "info",

    code: "LOGICAL_NETWORK_SUMMARY",

    message:
      "Logical railway network constructed.",

    details: {
      requestedLines: config.lines.length,

      importedLines: network.lines.length,

      nodes: network.nodes.length,

      segments: network.segments.length,

      stations: stations.length,
    },
  });

  return {
    state,
    diagnostics,
  };
}