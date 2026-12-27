import type {
  RailwayStatus,
} from "../../domain/railway/types.js";

import type { OsmWay } from "./types.js";

export function getRailwayStatus(
  way: OsmWay,
): RailwayStatus | null {
  const tags = way.tags;

  const railway = tags.railway;

  if (railway === "platform") {
    return null;
  }

  if (
    railway === "abandoned" ||
    tags["abandoned:railway"] === "rail"
  ) {
    return "abandoned";
  }

  if (
    railway === "disused" ||
    tags["disused:railway"] === "rail"
  ) {
    return "disused";
  }

  if (
    railway === "construction" &&
    tags.construction === "rail"
  ) {
    return "planned";
  }

  if (railway === "rail") {
    return "active";
  }

  return null;
}

/**
 * 本線以外として扱う線路か。
 */
export function isServiceTrack(
  way: OsmWay,
): boolean {
  const service = way.tags.service;

  return (
    service === "siding" ||
    service === "yard" ||
    service === "spur" ||
    service === "crossover"
  );
}

/**
 * Wayの採用可否を判定する。
 */
export function shouldIncludeWay(
  way: OsmWay,
  excludedWayIds: ReadonlySet<number>,
  allowedServiceWayIds: ReadonlySet<number>,
): boolean {
  if (excludedWayIds.has(way.id)) {
    return false;
  }

  if (getRailwayStatus(way) === null) {
    return false;
  }

  if (isServiceTrack(way)) {
    return allowedServiceWayIds.has(way.id);
  }

  return true;
}