export type Coordinate = [
  longitude: number,
  latitude: number,
];

export type NodeId = string;
export type SegmentId = string;
export type LineId = string;
export type StationId = string;

export type StationGroupId = string;

export type RailwayStatus =
  | "active"
  | "disused"
  | "abandoned"
  | "planned";

export type RailwaySource =
  | {
      type: "osm";
      wayIds: number[];
      relationIds?: number[];
    }
  | {
      type: "custom";
    };

/**
 * ネットワークの接続点・分岐点・終端。
 */
export interface RailwayNode {
  id: NodeId;
  coordinate: Coordinate;
}

/**
 * 2つのNode間を結ぶ論理的な線路。
 */
export interface RailwaySegment {
  id: SegmentId;

  startNodeId: NodeId;
  endNodeId: NodeId;

  coordinates: Coordinate[];

  status: RailwayStatus;
  source: RailwaySource;
}

/**
 * 路線を構成するSegmentへの参照。
 */
export interface RailwayLineSegment {
  segmentId: SegmentId;
  reversed: boolean;
}

/**
 * 論理的な鉄道路線。
 */
export interface RailwayLine {
  id: LineId;
  name: string;

  segments: RailwayLineSegment[];
}

/**
 * 鉄道ネットワーク上の位置。
 */
export type RailwayAnchor =
  | {
      type: "node";
      nodeId: NodeId;
    }
  | {
      type: "segment";
      segmentId: SegmentId;
      offsetM: number;
    };

/**
 * 駅の設置状態。
 */
export type StationPlacement =
  | "existing"
  | "planned"
  | "draft";

/**
 * 鉄道ネットワーク上の駅マーカー。
 * 同一groupIdを持つマーカーは同一駅として扱う。
 */
export interface RailwayStation {
  id: StationId;
  name: string;
  anchor: RailwayAnchor;
  placement: StationPlacement;
  groupId?: StationGroupId;
}

/**
 * 鉄道ネットワークの保存用データ。
 */
export interface RailwayNetwork {
  nodes: RailwayNode[];
  segments: RailwaySegment[];
  lines: RailwayLine[];
}

/**
 * 路線上における駅とその位置。
 */
export interface RailwayLineStation {
  station: RailwayStation;
  lineId: LineId;
  offsetM: number;
}

/**
 * 隣接駅。
 */
export interface AdjacentStation {
  station: RailwayStation;
  distanceM: number;
}

/**
 * 隣接駅表示の1ページ分。
 */
export interface StationAdjacency {
  lineIds: LineId[];
  station: RailwayStation;
  previous: AdjacentStation | null;
  next: AdjacentStation | null;
}

/**
 * Segment内の通過区間。
 *
 * fromOffsetM > toOffsetM の場合は逆方向。
 */
export interface RailwayTraversal {
  segmentId: SegmentId;

  fromOffsetM: number;
  toOffsetM: number;

  distanceM: number;
}

/**
 * 起点・中間地点・終点間の
 * 1区間分の経路探索結果。
 */
export interface RailwayRouteLeg {
  from: RailwayAnchor;
  to: RailwayAnchor;

  distanceM: number;

  traversals: RailwayTraversal[];

  coordinates: Coordinate[];
}

/**
 * 経路全体の探索結果。
 */
export interface RailwayRouteResult {
  distanceM: number;

  traversals: RailwayTraversal[];

  coordinates: Coordinate[];

  legs: RailwayRouteLeg[];
}

/**
 * 経路上における駅と距離情報。
 *
 * 同一駅を複数回通過する場合、
 * それぞれを独立した通過として扱う。
 */
export interface RailwayRouteStation {
  station: RailwayStation;

  /**
   * 経路起点からの累積距離。
   */
  cumulativeDistanceM: number;

  /**
   * 直前の駅からの距離。
   * 先頭駅の場合はnull。
   */
  distanceFromPreviousM: number | null;
}

/**
 * 鉄道ネットワークの編集対象となる状態。
 *
 * 将来的にはProjectの一部として扱う。
 */
export interface RailwayEditState {
  network: RailwayNetwork;
  stations: RailwayStation[];
}

/**
 * Segment分割時に生成するID。
 */
export interface SegmentSplitIds {
  nodeId: NodeId;
  firstSegmentId: SegmentId;
  secondSegmentId: SegmentId;
}

/**
 * Segment分割前後の対応関係。
 *
 * Anchorの再配置に利用する。
 */
export interface SegmentSplitMapping {
  oldSegmentId: SegmentId;

  startNodeId: NodeId;
  endNodeId: NodeId;
  splitNodeId: NodeId;

  firstSegmentId: SegmentId;
  secondSegmentId: SegmentId;

  originalLengthM: number;
  splitOffsetM: number;

  firstLengthM: number;
  secondLengthM: number;
}

/**
 * Segment分割の結果。
 */
export interface SegmentSplitResult {
  state: RailwayEditState;
  mapping: SegmentSplitMapping;
}