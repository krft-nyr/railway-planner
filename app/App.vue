<script setup lang="ts">
import {
  computed,
  onMounted,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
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
  createRouteGeoJSON,
} from "./railwayMapData.js";

import {
  createEmptyRouteSelection,
  resolveRouteSelection,
} from "../src/domain/railway/routeSelection.js";

import type {
  RailwayRouteSelection,
  RailwayRouteResolution,
} from "../src/domain/railway/routeSelection.js";

import {
  collectRouteStations,
} from "../src/domain/railway/routeStations.js";

import type {
  RailwayRouteStation,
} from "../src/domain/railway/types.js";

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
 * 現在編集中の経路。
 */
const routeSelection = ref<RailwayRouteSelection>(
  createEmptyRouteSelection(),
);

/**
 * 経路探索結果。
 *
 * 起点・終点・経由駅が変更されると
 * 自動的に再計算される。
 */
const routeResolution =
  computed<RailwayRouteResolution>(() => {

    const data = mapData.value;

    if (data === null) {
      return {
        status: "incomplete",
      };
    }

    return resolveRouteSelection(
      data.index,

      data.stations.map(
        (entry) => entry.station,
      ),

      routeSelection.value,
    );
  });

/**
 * 経路上の全駅と距離情報。
 *
 * 経路探索結果が変更された場合に
 * 自動的に再計算される。
 */
const routeStations =
  computed<RailwayRouteStation[]>(() => {
    const data = mapData.value;

    const resolution = routeResolution.value;

    if (
      data === null ||
      resolution.status !== "ready"
    ) {
      return [];
    }

    return collectRouteStations(
      data.index,

      data.stations.map(
        ({ station }) => station,
      ),

      resolution.result,
    );
  });

/**
 * 駅IDから駅名を取得する。
 */
function stationName(
  stationId: StationId | null,
): string {
  if (stationId === null) {
    return "未指定";
  }

  return (
    mapData.value?.stations.find(
      ({ station }) =>
        station.id === stationId,
    )?.station.name ?? "不明な駅"
  );
}

/**
 * 起点を設定する。
 */
function setRouteStart(
  stationId: StationId | null,
): void {
  routeSelection.value = {
    ...routeSelection.value,

    startStationId: stationId,
  };
}

/**
 * 終点を設定する。
 */
function setRouteEnd(
  stationId: StationId | null,
): void {
  routeSelection.value = {
    ...routeSelection.value,

    endStationId: stationId,
  };
}

/**
 * 経由駅を追加する。
 */
function appendRouteVia(
  stationId: StationId,
): void {
  routeSelection.value = {
    ...routeSelection.value,

    viaStationIds: [
      ...routeSelection.value.viaStationIds,
      stationId,
    ],
  };
}

/**
 * 経由駅を指定位置から削除する。
 */
function removeRouteVia(
  index: number,
): void {
  routeSelection.value = {
    ...routeSelection.value,

    viaStationIds:
      routeSelection.value.viaStationIds.filter(
        (_, i) => i !== index,
      ),
  };
}

/**
 * 経由駅の順番を変更する。
 */
function moveRouteVia(
  index: number,
  direction: -1 | 1,
): void {
  const stations = [
    ...routeSelection.value.viaStationIds,
  ];

  const targetIndex = index + direction;

  if (
    index < 0 ||
    index >= stations.length ||
    targetIndex < 0 ||
    targetIndex >= stations.length
  ) {
    return;
  }

  [
    stations[index],
    stations[targetIndex],
  ] = [
    stations[targetIndex],
    stations[index],
  ];

  routeSelection.value = {
    ...routeSelection.value,

    viaStationIds: stations,
  };
}

/**
 * 経路の方向を反転する。
 */
function reverseRouteSelection(): void {
  const selection = routeSelection.value;

  routeSelection.value = {
    startStationId:
      selection.endStationId,

    endStationId:
      selection.startStationId,

    viaStationIds: [
      ...selection.viaStationIds,
    ].reverse(),
  };
}

/**
 * 経路設定をリセットする。
 */
function resetRouteSelection(): void {
  routeSelection.value =
    createEmptyRouteSelection();
}

/**
 * MapLibreの経路描画を更新する。
 */
function updateRouteLayer(
  targetMap: MapLibreMap | null = map,
): void {
  if (
    !targetMap ||
    !targetMap.getLayer("railway")
  ) {
    return;
  }

  const resolution = routeResolution.value;

  const geojson = createRouteGeoJSON(
    resolution.status === "ready"
      ? resolution.result
      : null,
  );

  console.info("[Route]", {
    status: resolution.status,

    distanceM:
      resolution.status === "ready"
        ? resolution.result.distanceM
        : null,

    coordinateCount:
      resolution.status === "ready"
        ? resolution.result.coordinates.length
        : 0,

    featureCount: geojson.features.length,
  });

  // 以前の経路Layerを削除する。
  if (targetMap.getLayer("selected-route")) {
    targetMap.removeLayer("selected-route");
  }

  // Layerを削除してからSourceを削除する。
  if (targetMap.getSource("selected-route")) {
    targetMap.removeSource("selected-route");
  }

  // 経路が存在しない場合は描画しない。
  if (geojson.features.length === 0) {
    return;
  }

  // 実際の経路データを含むSourceを生成する。
  targetMap.addSource("selected-route", {
    type: "geojson",

    data: geojson,
  });

  // 最上位に経路Layerを追加する。
  targetMap.addLayer({
    id: "selected-route",

    type: "line",

    source: "selected-route",

    layout: {
      "line-cap": "round",
      "line-join": "round",
    },

    paint: {
      "line-color": "#2563eb",

      "line-opacity": 1,

      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],

        4, 2.5,

        10, 4.5,

        18, 7,
      ],
    },
  });

  targetMap.triggerRepaint();
}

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
 * 駅マーカーの表示状態を更新する。
 */
function refreshMarkerStyles(): void {
  const route = routeSelection.value;

  for (const [id, marker] of markers) {
    const element = marker.getElement();

    const selected =
      id === selectedStationId.value;

    const isStart =
      id === route.startStationId;

    const isEnd =
      id === route.endStationId;

    const isVia =
      route.viaStationIds.includes(id);

    element.classList.toggle(
      "station-marker--selected",
      selected,
    );

    element.classList.toggle(
      "station-marker--route-start",
      isStart,
    );

    element.classList.toggle(
      "station-marker--route-end",
      isEnd,
    );

    element.classList.toggle(
      "station-marker--route-via",
      isVia,
    );

    element.setAttribute(
      "aria-pressed",
      String(selected),
    );

    element.style.zIndex = selected
      ? "10"
      : isStart || isEnd || isVia
        ? "5"
        : "";
  }
}

/**
 * 駅の選択状態を更新する。
 */
function selectStation(
  stationId: StationId | null,
): void {
  selectedStationId.value = stationId;

  refreshMarkerStyles();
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

  instance.once("load", () => {
    updateRouteLayer(instance);
  });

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

/**
 * 経路設定が変更されたらマーカーを更新する。
 */
watch(
  routeSelection,
  () => {
    refreshMarkerStyles();
  },
);

/**
 * 経路探索結果が変更されたら
 * 地図上の経路を更新する。
 */
watch(
  routeResolution,
  () => {
    updateRouteLayer();
  },
);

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
      v-if="mapData"
      class="route-panel"
    >
      <header class="route-panel__header">
        <h2>経路設定</h2>
      </header>
      <div class="route-panel__body">
        <div class="route-waypoint">
          <span class="route-point route-point--start">
          </span>
          <div class="route-waypoint__content">
            <span class="route-waypoint__role">
              起点
            </span>
            <div class="route-waypoint__name">
              {{ stationName(routeSelection.startStationId) }}
            </div>
          </div>
          <button
            v-if="routeSelection.startStationId !== null"
            type="button"
            class="route-icon-button"
            aria-label="起点を解除"
            @click="setRouteStart(null)"
          >
            ×
          </button>
        </div>
        <div
          v-for="(stationId, index) in routeSelection.viaStationIds"
          :key="`${stationId}-${index}`"
          class="route-waypoint"
        >
          <span class="route-point route-point--via">
          </span>
          <div class="route-waypoint__content">
            <span class="route-waypoint__role">
              経由駅 {{ index + 1 }}
            </span>
            <div class="route-waypoint__name">
              {{ stationName(stationId) }}
            </div>
          </div>
          <div class="route-waypoint__actions">
            <button
              type="button"
              class="route-icon-button"
              aria-label="経由駅を上に移動"
              :disabled="index === 0"
              @click="moveRouteVia(index, -1)"
            >
              ↑
            </button>
            <button
              type="button"
              class="route-icon-button"
              aria-label="経由駅を下に移動"
              :disabled="
                index === routeSelection.viaStationIds.length - 1
              "
              @click="moveRouteVia(index, 1)"
            >
              ↓
            </button>
            <button
              type="button"
              class="route-icon-button"
              aria-label="経由駅を解除"
              @click="removeRouteVia(index)"
            >
              ×
            </button>
          </div>
        </div>

        <div class="route-waypoint">
          <span class="route-point route-point--end">
          </span>
          <div class="route-waypoint__content">
            <span class="route-waypoint__role">
              終点
            </span>
            <div class="route-waypoint__name">
              {{ stationName(routeSelection.endStationId) }}
            </div>
          </div>
          <button
            v-if="routeSelection.endStationId !== null"
            type="button"
            class="route-icon-button"
            aria-label="終点を解除"
            @click="setRouteEnd(null)"
          >
            ×
          </button>
        </div>
        <div
          class="route-summary"
          aria-live="polite"
        >
          <template v-if="routeResolution.status === 'ready'">
            <span class="route-summary__label">
              総距離
            </span>
            <strong class="route-summary__distance">
              {{
                (routeResolution.result.distanceM / 1000)
                  .toFixed(3)
              }} km
            </strong>
          </template>
          <span
            v-else-if="routeResolution.status === 'unreachable'"
            class="route-summary__error"
          >
            接続可能な経路が見つかりません。
          </span>
          <span
            v-else-if="routeResolution.status === 'invalid'"
            class="route-summary__error"
          >
            指定した駅が存在しません。
          </span>
          <span
            v-else
            class="route-summary__hint"
          >
            地図上の駅をクリックして起終点を指定
          </span>
        </div>
        <div class="route-panel__actions">

          <button
            type="button"
            class="route-action-button"
            :disabled="routeResolution.status !== 'ready'"
            @click="reverseRouteSelection"
          >
            起終点を反転
          </button>

          <button
            type="button"
            class="route-action-button"
            @click="resetRouteSelection"
          >
            リセット
          </button>

        </div>
        <section
          v-if="routeResolution.status === 'ready'"
          class="route-stations"
        >
          <header class="route-stations__header">
            <h3>経路上の駅</h3>
            <span class="route-stations__count">
              {{ routeStations.length }} 駅
            </span>
          </header>
          <table class="route-stations__table">
            <thead>
              <tr>
                <th>駅名</th>
                <th>駅間 km</th>
                <th>累積 km</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(entry, index) in routeStations"
                :key="`${entry.station.id}-${index}`"
                :class="{
                  'route-stations__row--selected':
                    selectedStationId === entry.station.id,
                }"
              >
                <td>
                  <button
                    type="button"
                    class="route-stations__station"
                    @click="selectStation(entry.station.id)"
                  >
                    <span
                      class="route-stations__point"
                      :class="{
                        'route-stations__point--start':
                          index === 0,

                        'route-stations__point--end':
                          index === routeStations.length - 1,
                      }"
                    ></span>
                    <span>
                      {{ entry.station.name }}
                    </span>
                  </button>
                </td>
                <td>
                  {{
                    entry.distanceFromPreviousM === null
                      ? "—"
                      : (
                          entry.distanceFromPreviousM / 1000
                        ).toFixed(3)
                  }}
                </td>
                <td>
                  {{
                    (
                      entry.cumulativeDistanceM / 1000
                    ).toFixed(3)
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </aside>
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
        <div class="station-route-actions">
        <button
          type="button"
          class="station-route-button station-route-button--start"
          @click="setRouteStart(selectedStation.station.id)"
        >
          起点に設定
        </button>
        <button
          type="button"
          class="station-route-button station-route-button--end"
          @click="setRouteEnd(selectedStation.station.id)"
        >
          終点に設定
        </button>
        <button
          type="button"
          class="station-route-button station-route-button--via"
          @click="appendRouteVia(selectedStation.station.id)"
        >
          経由駅に追加
        </button>
      </div>
      </div>
    </aside>
  </main>
</template>