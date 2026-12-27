import type {
  FeatureCollection,
  LineString,
} from "geojson";

import type {
  Coordinate,
  RailwayEditState,
  RailwayStation,
  RailwayStatus,
  RailwayRouteResult,
  SegmentId,
} from "../src/domain/railway/types.js";

import type {
  RailwayNetworkIndex,
} from "../src/domain/railway/network.js";

import {
  validateEditState,
} from "../src/domain/railway/editing/state.js";

import {
  anchorCoordinate,
} from "../src/domain/railway/anchor.js";

export interface RailwayMapSegmentProperties {
  segmentId: SegmentId;
  status: RailwayStatus;
}

export interface RailwayMapStation {
  station: RailwayStation;
  coordinate: Coordinate;
}

export interface RailwayMapData {
  index: RailwayNetworkIndex;

  railway: FeatureCollection<
    LineString,
    RailwayMapSegmentProperties
  >;

  stations: RailwayMapStation[];
}

export function createRailwayMapData(
  state: RailwayEditState,
): RailwayMapData {
  const index = validateEditState(state);

  const railway: RailwayMapData["railway"] = {
    type: "FeatureCollection",

    features: state.network.segments.map(
      (segment) => ({
        type: "Feature",

        id: segment.id,

        properties: {
          segmentId: segment.id,
          status: segment.status,
        },

        geometry: {
          type: "LineString",

          coordinates: segment.coordinates.map(
            ([longitude, latitude]) => [
              longitude,
              latitude,
            ],
          ),
        },
      }),
    ),
  };

  const stations: RailwayMapStation[] =
    state.stations.map((station) => ({
      station,

      coordinate: anchorCoordinate(
        index,
        station.anchor,
      ),
    }));

  return {
    index,
    railway,
    stations,
  };
}

/**
 * 経路探索結果を描画用GeoJSONへ変換する。
 */
export function createRouteGeoJSON(
  result: RailwayRouteResult | null,
): FeatureCollection<LineString> {
  if (
    result === null ||
    result.coordinates.length < 2
  ) {
    return {
      type: "FeatureCollection",
      features: [],
    };
  }

  return {
    type: "FeatureCollection",

    features: [
      {
        type: "Feature",

        properties: {},

        geometry: {
          type: "LineString",

          coordinates: result.coordinates.map(
            ([longitude, latitude]) => [
              longitude,
              latitude,
            ],
          ),
        },
      },
    ],
  };
}