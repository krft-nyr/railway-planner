import type {
  Coordinate,
  RailwayStatus,
  RailwayEditState,
} from "../../domain/railway/types.js";

export type OsmTags = Record<string, string>;

export interface OsmNode {
  id: number;
  coordinate: Coordinate;
}

export interface OsmWay {
  id: number;
  tags: OsmTags;
  nodes: OsmNode[];
}

export interface OsmRelation {
  id: number;
  tags: OsmTags;
  wayIds: number[];
  nodeIds: number[];
  childRelationIds: number[];
}

export interface OsmStation extends OsmNode {
  tags: OsmTags;
}

export interface OsmDataset {
  relations: OsmRelation[];
  ways: OsmWay[];
  stations: OsmStation[];

  missingRelationIds: number[];
  missingWayIds: number[];
  invalidWayIds: number[];
}

export interface OsmLineConfig {
  id: string;
  relationId: number;
  name?: string;

  startNodeId?: number;
  endNodeId?: number;
  viaNodeIds?: number[];

  includeWayIds?: number[];
  excludeWayIds?: number[];
  allowServiceWayIds?: number[];
}

export interface OsmImportConfig {
  lines: OsmLineConfig[];

  stationMaxDistanceM: number;
  stationAmbiguityM: number;

  stationLineOverrides?: Record<string, string>;
}

/**
 * OSM変換処理専用の物理Edge。
 */
export interface PhysicalEdge {
  wayId: number;

  from: OsmNode;
  to: OsmNode;

  status: RailwayStatus;

  distanceM: number;
  cost: number;
}

/**
 * 路線ごとに抽出された代表経路。
 */
export interface RepresentativeLine {
  id: string;
  name: string;
  relationId: number;

  nodeIds: number[];
  edges: PhysicalEdge[];
}

export interface OsmImportDiagnostic {
  level: "info" | "warning" | "error";

  code: string;
  message: string;

  lineId?: string;

  details?: Record<string, unknown>;
}

export interface OsmImportResult {
  state: RailwayEditState;

  diagnostics: OsmImportDiagnostic[];
}