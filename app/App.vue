<script setup lang="ts">
import {
  computed,
  onMounted,
  onBeforeUnmount,
  ref,
  shallowRef,
} from "vue";

import {
  Map as MapLibreMap,
  Marker,
  LngLatBounds,
  NavigationControl,
  ScaleControl,
  AttributionControl,
} from "maplibre-gl";

import type {
  RailwayEditState,
  StationId,
} from "../src/domain/railway/types.js";

import type {
  RailwayMapData,
  RailwayMapStation,
} from "./railwayMapData.js";

import {
  createRailwayMapData,
} from "./railwayMapData.js";

import railwayDataUrl
  from "../data/logical/sakhalin-core.json?url";


const mapContainer = ref<HTMLDivElement | null>(null);

const mapData = shallowRef<RailwayMapData | null>(
  null,
);

const selectedStationId = ref<StationId | null>(
  null,
);

const loading = ref(true);

const errorMessage = ref("");

const abortController = new AbortController();

let map: MapLibreMap | null = null;

const markers = new Map<StationId, Marker>();


/**
 * 現在選択されている駅。
 */
const selectedStation = computed(() => {
  return (
    mapData.value?.stations.find(
      ({ station }) =>
        station.id === selectedStationId.value,
    ) ?? null
  );
});


/**
 * 駅の選択状態を更新する。
 */
function selectStation(
  stationId: StationId | null,
): void {
  selectedStationId.value = stationId;

  for (const [id, marker] of markers) {
    const element = marker.getElement();

    const selected = id === stationId;

    element.classList.toggle(
      "station-marker--selected",
      selected,
    );

    element.setAttribute(
      "aria-pressed",
      String(selected),
    );

    element.style.zIndex = selected
      ? "10"
      : "";
  }
}


/**
 * 駅マーカーを生成する。
 */
function createStationMarker(
  entry: RailwayMapStation,
): Marker {
  const { station, coordinate } = entry;

  const element = document.createElement("button");

  element.type = "button";

  element.className = "station-marker";

  element.setAttribute(
    "aria-label",
    station.name,
  );

  element.setAttribute(
    "aria-pressed",
    "false",
  );

  const label = document.createElement("span");

  label.className = "station-marker__label";

  label.textContent = station.name;

  element.appendChild(label);

  element.addEventListener(
    "click",
    (event) => {
      event.stopPropagation();

      selectStation(station.id);
    },
  );

  return new Marker({
    element,
    anchor: "center",
  }).setLngLat(coordinate);
}


/**
 * 全駅のマーカーを描画する。
 */
function renderStations(
  targetMap: MapLibreMap,
  data: RailwayMapData,
): void {
  for (const marker of markers.values()) {
    marker.remove();
  }

  markers.clear();

  for (const entry of data.stations) {
    const marker = createStationMarker(entry);

    marker.addTo(targetMap);

    markers.set(
      entry.station.id,
      marker,
    );
  }

  selectStation(selectedStationId.value);
}


/**
 * 鉄道ネットワーク全体が収まる範囲に移動する。
 */
function fitRailwayBounds(
  targetMap: MapLibreMap,
  data: RailwayMapData,
): void {
  const bounds = new LngLatBounds();

  for (const feature of data.railway.features) {
    for (
      const coordinate
      of feature.geometry.coordinates
    ) {
      bounds.extend([
        coordinate[0],
        coordinate[1],
      ]);
    }
  }

  if (!bounds.isEmpty()) {
    targetMap.fitBounds(bounds, {
      padding: 60,
      maxZoom: 12,
      duration: 0,
    });
  }
}


/**
 * MapLibreを初期化する。
 */
function initializeMap(
  container: HTMLDivElement,
  data: RailwayMapData,
): MapLibreMap {
  const instance = new MapLibreMap({
    container,

    center: [142.7, 48.5],

    zoom: 5,

    minZoom: 2,

    maxZoom: 19,

    attributionControl: false,

    style: {
      version: 8,

      sources: {
        osm: {
          type: "raster",

          tiles: [
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          ],

          tileSize: 256,

          maxzoom: 19,

          attribution:
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
        },

        railway: {
          type: "geojson",

          data: data.railway,

          attribution:
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
        },
      },

      layers: [
        {
          id: "background",

          type: "background",

          paint: {
            "background-color": "#dbe5e8",
          },
        },

        {
          id: "osm",

          type: "raster",

          source: "osm",

          paint: {
            "raster-opacity": 0.8,
          },
        },

        {
          id: "railway-outline",

          type: "line",

          source: "railway",

          layout: {
            "line-cap": "round",
            "line-join": "round",
          },

          paint: {
            "line-color": "#ffffff",

            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              4, 3,
              10, 5,
              18, 9,
            ],
          },
        },

        {
          id: "railway",

          type: "line",

          source: "railway",

          layout: {
            "line-cap": "round",
            "line-join": "round",
          },

          paint: {
            "line-color": "#475569",

            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              4, 1.5,
              10, 3,
              18, 6,
            ],
          },
        },
      ],
    },
  });

  instance.addControl(
    new NavigationControl({
      showCompass: false,
    }),
    "top-left",
  );

  instance.addControl(
    new ScaleControl({
      unit: "metric",
    }),
    "bottom-left",
  );

  instance.addControl(
    new AttributionControl({
      compact: false,
    }),
    "bottom-right",
  );

  instance.on("click", () => {
    selectStation(null);
  });

  instance.on("error", (event) => {
    console.warn(
      "MapLibre error:",
      event.error,
    );
  });

  return instance;
}


/**
 * データの読み込みと初期描画。
 */
async function initialize(): Promise<void> {
  try {
    loading.value = true;

    const response = await fetch(
      railwayDataUrl,
      {
        signal: abortController.signal,
      },
    );

    if (!response.ok) {
      throw new Error(
        `鉄道データの読み込みに失敗: ${response.status}`,
      );
    }

    const state =
      await response.json() as RailwayEditState;

    if (
      abortController.signal.aborted ||
      !mapContainer.value
    ) {
      return;
    }

    const data = createRailwayMapData(state);

    mapData.value = data;

    map = initializeMap(
      mapContainer.value,
      data,
    );

    renderStations(map, data);

    fitRailwayBounds(map, data);
  } catch (error) {
    if (abortController.signal.aborted) {
      return;
    }

    errorMessage.value =
      error instanceof Error
        ? error.message
        : String(error);
  } finally {
    if (!abortController.signal.aborted) {
      loading.value = false;
    }
  }
}


onMounted(() => {
  void initialize();
});


onBeforeUnmount(() => {
  abortController.abort();

  for (const marker of markers.values()) {
    marker.remove();
  }

  markers.clear();

  map?.remove();

  map = null;
});
</script>


<template>
  <main class="railway-planner">

    <div
      ref="mapContainer"
      class="map-container"
    ></div>

    <div
      v-if="loading"
      class="map-message"
    >
      鉄道ネットワークを読み込み中……
    </div>

    <div
      v-if="errorMessage"
      class="map-message map-message--error"
    >
      {{ errorMessage }}
    </div>

    <aside
      v-if="selectedStation"
      class="station-panel"
    >
      <header class="station-panel__header">

        <h2>駅情報</h2>

        <button
          class="station-panel__close"
          type="button"
          aria-label="駅情報を閉じる"
          @click="selectStation(null)"
        >
          ×
        </button>

      </header>

      <div class="station-panel__body">

        <h3 class="station-panel__name">
          {{ selectedStation.station.name }}
        </h3>

        <dl class="station-info">

          <dt>設置状態</dt>

          <dd>
            {{
              selectedStation.station.placement === "existing"
                ? "既設駅"
                : selectedStation.station.placement === "draft"
                  ? "仮設置"
                  : "新設駅"
            }}
          </dd>

          <dt>緯度</dt>

          <dd>
            {{
              selectedStation.coordinate[1].toFixed(6)
            }}
          </dd>

          <dt>経度</dt>

          <dd>
            {{
              selectedStation.coordinate[0].toFixed(6)
            }}
          </dd>

        </dl>

      </div>

    </aside>

  </main>
</template>