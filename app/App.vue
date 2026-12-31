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

import { snapToNetwork } from "../src/domain/railway/anchor.js";

import {
  createStationEditHistory,
  applyStationEdit,
  undoStationEdit,
  redoStationEdit,
} from "../src/domain/railway/editing/stationEditing.js";

import type {
  StationEditHistory,
  StationEditAction,
} from "../src/domain/railway/editing/stationEditing.js";

import type {
  SegmentId,
  RailwayRouteStation,
} from "../src/domain/railway/types.js";

import {
  createEmptyStationSelection,
  updateStationSelection,
  countStationIdentities,
} from "./stationSelection.js";

import type { StationSelection } from "./stationSelection.js";

import StationMergeDialog from "./components/StationMergeDialog.vue";
import { createStationMergeRequest } from "./stationGrouping.js";
import type { StationMergeRequest } from "./stationGrouping.js";

import railwayDataUrl
  from "../data/logical/sakhalin-core.json?url";


const mapContainer = ref<HTMLDivElement | null>(null);

const mapData = shallowRef<RailwayMapData | null>(
  null,
);

const stationSelection = ref<StationSelection>(
  createEmptyStationSelection(),
);

const selectedStationId = computed(
  () => stationSelection.value.primaryId,
);

const selectedStationIds = computed(
  () => new Set(stationSelection.value.stationIds),
);

const loading = ref(true);

const errorMessage = ref("");

const abortController = new AbortController();

let map: MapLibreMap | null = null;

const markers = new Map<StationId, Marker>();

type EditorMode = "station" | "route";

type StationTool = "none" | "place" | "delete";

const editorMode = ref<EditorMode>("route");
const stationTool = ref<StationTool>("none");

const stationHistory = shallowRef<StationEditHistory | null>(null);

const stationNameInput = ref("");

let nextStationNumber = 0;

let nextStationGroupNumber = 0;

const pendingStationMerge = shallowRef<StationMergeRequest | null>(null);

const draftStationIds = computed(() => new Set(
  stationHistory.value?.present.data.stations
    .filter((station) => station.placement === "draft")
    .map((station) => station.id) ?? [],
));

const pendingDeletionIds = computed(() => new Set(
  stationHistory.value?.present.pendingDeletionIds ?? [],
));

const canUndoStationEdit = computed(
  () => (stationHistory.value?.past.length ?? 0) > 0,
);

const canRedoStationEdit = computed(
  () => (stationHistory.value?.future.length ?? 0) > 0,
);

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
 * 実際の経路探索で採用された起点マーカー。
 */
const resolvedRouteStartStationId = computed<StationId | null>(() => {
  const resolution = routeResolution.value;

  return resolution.status === "ready"
    ? resolution.resolvedStartStationId
    : routeSelection.value.startStationId;
});

/**
 * 実際の経路探索で採用された終点マーカー。
 */
const resolvedRouteEndStationId = computed<StationId | null>(() => {
  const resolution = routeResolution.value;

  return resolution.status === "ready"
    ? resolution.resolvedEndStationId
    : routeSelection.value.endStationId;
});

/**
 * 経路上の全駅と距離情報。
 */
const routeStations = computed<RailwayRouteStation[]>(() => {
  const data = mapData.value;
  const resolution = routeResolution.value;

  if (
    data === null ||
    resolution.status !== "ready"
  ) {
    return [];
  }

  const waypointStationIds = [
    resolution.resolvedStartStationId,
    ...routeSelection.value.viaStationIds,
    resolution.resolvedEndStationId,
  ];

  return collectRouteStations(
    data.index,
    data.stations.map(({ station }) => station),
    resolution.result,
    waypointStationIds,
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

const selectedStationEntries = computed(() =>
  mapData.value?.stations.filter(
    ({ station }) => selectedStationIds.value.has(station.id),
  ) ?? [],
);

const selectedStationCount = computed(() =>
  countStationIdentities(
    selectedStationEntries.value.map(({ station }) => station),
  ),
);

const stationGroupingEnabled = computed(() =>
  editorMode.value === "station" &&
  stationTool.value === "none" &&
  draftStationIds.value.size === 0 &&
  pendingDeletionIds.value.size === 0,
);

const stationMergeRequest = computed(() => {
  if (!stationGroupingEnabled.value || !stationHistory.value) {
    return null;
  }

  return createStationMergeRequest(
    stationHistory.value.present.data.stations,
    stationSelection.value.stationIds,
    selectedStationId.value,
  );
});

const canMergeSelectedStations = computed(
  () => stationMergeRequest.value !== null,
);

const canSplitSelectedStation = computed(() =>
  stationGroupingEnabled.value &&
  selectedStationCount.value === 1 &&
  selectedStationIds.value.size > 1 &&
  selectedStation.value?.station.groupId !== undefined,
);

const stationPanelTitle = computed(() => {
  if (editorMode.value === "route") {
    return "駅情報";
  }

  if (stationTool.value === "place") {
    return "駅編集（仮設置）";
  }

  if (stationTool.value === "delete") {
    return "駅編集（仮削除）";
  }

  if (selectedStationCount.value > 1) {
    return "駅編集（複数選択）";
  }

  return "駅編集";
});

const showStationPanel = computed(
  () =>
    selectedStation.value !== null ||
    (
      editorMode.value === "station" &&
      stationTool.value !== "none"
    ),
);

watch(selectedStation, (entry) => {
  stationNameInput.value = entry?.station.name ?? "";
}, { flush: "sync" });

watch(stationMergeRequest, (request) => {
  if (
    pendingStationMerge.value !== null &&
    pendingStationMerge.value !== request
  ) {
    pendingStationMerge.value = null;
  }
});

/**
 * 駅編集と経路設定を切り替える。
 */
function setEditorMode(mode: EditorMode): void {
  if (editorMode.value === mode) {
    return;
  }

  editorMode.value = mode;
  selectStation(null);
}

/**
 * 駅設置・駅削除ツールを切り替える。
 */
function toggleStationTool(tool: "place" | "delete"): void {
  if (tool === "place" && pendingDeletionIds.value.size > 0) {
    return;
  }

  if (tool === "delete" && draftStationIds.value.size > 0) {
    return;
  }

  if (stationTool.value === tool) {
    if (
      draftStationIds.value.size > 0 ||
      pendingDeletionIds.value.size > 0
    ) {
      selectStation(null);
      return;
    }

    stationTool.value = "none";
  } else {
    stationTool.value = tool;
  }

  selectStation(null);
}

/**
 * 削除された駅を経路設定から取り除く。
 */
function cleanRouteSelection(data: RailwayMapData): void {
  const stationIds = new Set(
    data.stations.map(({ station }) => station.id),
  );

  const selection = routeSelection.value;

  const startStationId =
    selection.startStationId !== null &&
    stationIds.has(selection.startStationId)
      ? selection.startStationId
      : null;

  const endStationId =
    selection.endStationId !== null &&
    stationIds.has(selection.endStationId)
      ? selection.endStationId
      : null;

  const viaStationIds = selection.viaStationIds.filter(
    (id) => stationIds.has(id),
  );

  if (
    startStationId === selection.startStationId &&
    endStationId === selection.endStationId &&
    viaStationIds.length === selection.viaStationIds.length
  ) {
    return;
  }

  routeSelection.value = {
    startStationId,
    endStationId,
    viaStationIds,
  };
}

/**
 * 編集履歴から駅状態と地図表示を更新する。
 */
function syncStationHistory(
  history: StationEditHistory,
  stationId: StationId | null,
): void {
  const data = createRailwayMapData(history.present.data);

  stationHistory.value = history;
  mapData.value = data;

  // Undo/Redoで仮操作が復活した場合も対応するツールへ戻す。
  if (draftStationIds.value.size > 0) {
    stationTool.value = "place";
  } else if (pendingDeletionIds.value.size > 0) {
    stationTool.value = "delete";
  }

  cleanRouteSelection(data);

  selectStation(stationId);

  if (map) {
    renderStations(map, data);
  }
}

/**
 * 駅編集操作を実行する。
 */
function commitStationEdit(
  action: StationEditAction,
  stationId: StationId | null = selectedStationId.value,
): void {
  const history = stationHistory.value;

  if (!history) {
    return;
  }

  const next = applyStationEdit(history, action);

  if (next !== history) {
    syncStationHistory(next, stationId);
  } else {
    selectStation(stationId);
  }
}

/**
 * 駅グループのIDを生成する。
 */
function allocateStationGroupId(): string {
  const stations = stationHistory.value?.present.data.stations ?? [];
  const usedIds = new Set(stations.map((station) => station.groupId));

  let groupId: string;

  do {
    groupId = `station-group-${++nextStationGroupNumber}`;
  } while (usedIds.has(groupId));

  return groupId;
}

/**
 * 駅統合を確定する。
 */
function commitStationMerge(
  request: StationMergeRequest,
  name?: string,
): void {
  if (stationMergeRequest.value !== request) {
    return;
  }

  if (name !== undefined && !request.names.includes(name)) {
    return;
  }

  commitStationEdit({
    type: "merge-stations",
    stationIds: request.stationIds,
    groupId: allocateStationGroupId(),
    name,
  }, request.primaryId);
}

/**
 * 選択中の駅の統合を開始する。
 */
function startStationMerge(): void {
  const request = stationMergeRequest.value;

  if (request === null) {
    return;
  }

  if (request.names.length === 1) {
    commitStationMerge(request);
    return;
  }

  pendingStationMerge.value = request;
}

/**
 * ダイアログで指定された駅名を使用して統合する。
 */
function confirmStationMerge(name?: string): void {
  const request = pendingStationMerge.value;
  pendingStationMerge.value = null;

  if (request !== null) {
    commitStationMerge(request, name);
  }
}

/**
 * 駅統合をキャンセルする。
 */
function cancelStationMerge(): void {
  pendingStationMerge.value = null;
}

/**
 * 選択中の駅グループを分割する。
 */
function splitSelectedStation(): void {
  const stationId = selectedStationId.value;

  if (!canSplitSelectedStation.value || stationId === null) {
    return;
  }

  commitStationEdit({
    type: "split-station-group",
    stationId,
  }, stationId);
}

/**
 * 駅名を保存する。
 */
function saveStationName(): void {
  const stationId = selectedStationId.value;

  if (
    stationId === null ||
    selectedStationCount.value > 1 ||
    !stationNameInput.value.trim()
  ) {
    return;
  }

  commitStationEdit({
    type: "rename",
    stationId,
    name: stationNameInput.value,
  });
}
/**
 * 仮設置を確定・キャンセルする。
 * 駅未選択時はすべての仮設置駅を対象とする。
 */
function resolveStationPlacement(confirm: boolean): void {
  const stationId = selectedStationId.value ?? undefined;

  commitStationEdit({
    type: "resolve-placement",
    stationId,
    confirm,
    name: confirm && stationId !== undefined
      ? stationNameInput.value
      : undefined,
  }, null);
}

/**
 * 仮削除を確定・キャンセルする。
 * 駅未選択時はすべての仮削除駅を対象とする。
 */
function resolveStationDeletion(confirm: boolean): void {
  commitStationEdit({
    type: "resolve-deletion",
    stationId: selectedStationId.value ?? undefined,
    confirm,
  }, null);
}

/**
 * Undoを実行する。
 */
function undoStationChange(): void {
  const history = stationHistory.value;

  if (!history) {
    return;
  }

  const next = undoStationEdit(history);

  if (next !== history) {
    syncStationHistory(next, null);
  }
}

/**
 * Redoを実行する。
 */
function redoStationChange(): void {
  const history = stationHistory.value;

  if (!history) {
    return;
  }

  const next = redoStationEdit(history);

  if (next !== history) {
    syncStationHistory(next, null);
  }
}

/**
 * 駅編集用のキーボードショートカットを処理する。
 */
function handleEditorKeyDown(event: KeyboardEvent): void {
  if (
    editorMode.value !== "station" ||
    pendingStationMerge.value !== null ||
    event.defaultPrevented ||
    event.isComposing ||
    !event.ctrlKey ||
    event.altKey ||
    event.metaKey
  ) {
    return;
  }

  // テキスト入力中はブラウザ標準のUndo/Redoを優先する。
  const target = event.target;

  if (
    target instanceof HTMLElement &&
    (
      target.isContentEditable ||
      target.closest("input, textarea, select")
    )
  ) {
    return;
  }

  const key = event.key.toLowerCase();
  const isUndo = key === "z" && !event.shiftKey;
  const isRedo =
    (key === "y" && !event.shiftKey) ||
    (key === "z" && event.shiftKey);

  if (!isUndo && !isRedo) {
    return;
  }

  event.preventDefault();

  if (event.repeat) {
    return;
  }

  if (isUndo && canUndoStationEdit.value) {
    undoStationChange();
  } else if (isRedo && canRedoStationEdit.value) {
    redoStationChange();
  }
}

/**
 * 駅マーカーがクリックされた場合の処理。
 */
function handleStationClick(
  stationId: StationId,
  shiftKey = false,
): void {
  if (editorMode.value === "route" || stationTool.value === "none") {
    selectStation(stationId, shiftKey);
    return;
  }

  if (stationTool.value === "place") {
    selectStation(
      draftStationIds.value.has(stationId)
        ? stationId
        : null,
    );
    return;
  }

  if (stationTool.value === "delete") {
    if (pendingDeletionIds.value.has(stationId)) {
      selectStation(stationId);
    } else {
      commitStationEdit({
        type: "mark-deletion",
        stationId,
      }, stationId);
    }
  }
}

/**
 * 駅マーカーの表示状態を更新する。
 */
function refreshMarkerStyles(): void {
  const route = routeSelection.value;
  const isRouteMode = editorMode.value === "route";
  const startStationId = resolvedRouteStartStationId.value;
  const endStationId = resolvedRouteEndStationId.value;

  for (const [id, marker] of markers) {
    const element = marker.getElement();

    const selected = selectedStationIds.value.has(id);
    const isStart = isRouteMode && id === startStationId;
    const isEnd = isRouteMode && id === endStationId;
    const isVia = isRouteMode && route.viaStationIds.includes(id);
    const isDraft = draftStationIds.value.has(id);
    const isPendingDeletion = pendingDeletionIds.value.has(id);

    element.classList.toggle("station-marker--selected", selected);
    element.classList.toggle("station-marker--route-start", isStart);
    element.classList.toggle("station-marker--route-end", isEnd);
    element.classList.toggle("station-marker--route-via", isVia);
    element.classList.toggle("station-marker--draft", isDraft);
    element.classList.toggle(
      "station-marker--pending-deletion",
      isPendingDeletion,
    );

    element.setAttribute("aria-pressed", String(selected));

    element.style.zIndex = selected
      ? "10"
      : isStart || isEnd || isVia || isDraft || isPendingDeletion
        ? "5"
        : "";
  }
}

/**
 * 駅の選択状態を更新する。
 */
function selectStation(
  stationId: StationId | null,
  additive = false,
): void {
  const stations = mapData.value?.stations.map(
    ({ station }) => station,
  ) ?? [];

  const groupSelectionEnabled =
    editorMode.value === "station" &&
    stationTool.value === "none";

  const mode = groupSelectionEnabled
    ? additive
      ? "toggle-group"
      : "group"
    : "single";

  stationSelection.value = updateStationSelection(
    stations,
    stationSelection.value,
    stationId,
    mode,
  );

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

  // Shift＋クリックとMapLibreのBox Zoomの競合を防ぐ。
  element.addEventListener("mousedown", (event) => {
    if (
      event.button === 0 &&
      event.shiftKey &&
      editorMode.value === "station" &&
      stationTool.value === "none"
    ) {
      event.stopPropagation();
    }
  });

  element.addEventListener("click", (event) => {
    event.stopPropagation();
    handleStationClick(station.id, event.shiftKey);
  });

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

  refreshMarkerStyles();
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

  instance.on("click", (event) => {
    const data = mapData.value;

    if (
      editorMode.value === "station" &&
      stationTool.value === "place" &&
      data !== null &&
      instance.getLayer("railway")
    ) {
      const { x, y } = event.point;

      // クリック地点の周囲8pxに描画されている線路を取得する。
      const features = instance.queryRenderedFeatures(
        [
          [x - 8, y - 8],
          [x + 8, y + 8],
        ],
        { layers: ["railway"] },
      );

      const segmentIds = new Set<SegmentId>();

      for (const feature of features) {
        const segmentId = feature.properties?.segmentId;

        if (typeof segmentId === "string") {
          segmentIds.add(segmentId);
        }
      }

      if (segmentIds.size > 0) {
        const snapped = snapToNetwork(
          data.index,
          [event.lngLat.lng, event.lngLat.lat],
          Number.MAX_VALUE,
          segmentIds,
        );

        if (snapped) {
          let stationId: StationId;

          do {
            stationId = `custom-station-${++nextStationNumber}`;
          } while (
            data.stations.some(
              ({ station }) => station.id === stationId,
            )
          );

          commitStationEdit({
            type: "add-draft",
            station: {
              id: stationId,
              name: "新設駅",
              anchor: snapped.anchor,
            },
          }, stationId);

          return;
        }
      }
    }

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

    stationHistory.value = createStationEditHistory(state);

    const data = createRailwayMapData(
      stationHistory.value.present.data,
    );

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
 * 経路探索結果が変更されたら経路とマーカーを更新する。
 */
watch(routeResolution, () => {
  updateRouteLayer();
  refreshMarkerStyles();
});

onMounted(() => {
  window.addEventListener("keydown", handleEditorKeyDown);
  void initialize();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleEditorKeyDown);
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
        <div class="editor-mode-tabs">
          <button
            type="button"
            :class="{ 'editor-mode-tab--active': editorMode === 'station' }"
            class="editor-mode-tab"
            @click="setEditorMode('station')"
          >
            駅編集
          </button>
          <button
            type="button"
            :class="{ 'editor-mode-tab--active': editorMode === 'route' }"
            class="editor-mode-tab"
            @click="setEditorMode('route')"
          >
            経路設定
          </button>
        </div>
      </header>
      <div v-if="editorMode === 'route'" class="route-panel__body">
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
                          entry.station.id === resolvedRouteStartStationId &&
                          Math.abs(entry.cumulativeDistanceM) <= 0.000001,
                        'route-stations__point--end':
                          entry.station.id === resolvedRouteEndStationId &&
                          Math.abs(
                            entry.cumulativeDistanceM -
                            routeResolution.result.distanceM
                          ) <= 0.000001,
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
      <div v-else class="route-panel__body">
      <div class="station-editor-tools">
        <button
          type="button"
          class="station-editor-tool station-editor-tool--place"
          :class="{ 'station-editor-tool--active': stationTool === 'place' }"
          :disabled="pendingDeletionIds.size > 0"
          :aria-pressed="stationTool === 'place'"
          @click="toggleStationTool('place')"
        >
          駅設置
        </button>
        <button
          type="button"
          class="station-editor-tool station-editor-tool--delete"
          :class="{ 'station-editor-tool--active': stationTool === 'delete' }"
          :disabled="draftStationIds.size > 0"
          :aria-pressed="stationTool === 'delete'"
          @click="toggleStationTool('delete')"
        >
          駅削除
        </button>
      </div>
      <div class="station-editor-status">
        <template v-if="stationTool === 'place'">
          <span>線路上をクリックして駅を設置</span>
          <strong>仮設置中：{{ draftStationIds.size }}駅</strong>
        </template>
        <template v-else-if="stationTool === 'delete'">
          <span>駅をクリックして仮削除</span>
          <strong>仮削除中：{{ pendingDeletionIds.size }}駅</strong>
        </template>
        <template v-else>
          <span>編集する駅を選択</span>
          <span>Shift＋クリックで複数選択</span>
        </template>
      </div>
    </div>
    </aside>
    <aside v-if="showStationPanel" class="station-panel">
    <header class="station-panel__header">
      <h2>{{ stationPanelTitle }}</h2>
      <button
        v-if="selectedStation"
        class="station-panel__close"
        type="button"
        aria-label="駅情報を閉じる"
        @click="selectStation(null)"
      >
        ×
      </button>
    </header>
    <div class="station-panel__body">
      <template v-if="selectedStationCount > 1">
        <div class="station-selection-summary">
          {{ selectedStationCount }}駅選択中
          （{{ selectedStationIds.size }}マーカー）
        </div>
        <ul class="station-selection-list">
          <li
            v-for="entry in selectedStationEntries"
            :key="entry.station.id"
            class="station-selection-item"
          >
            <strong>{{ entry.station.name }}</strong>
            <span>
              緯度 {{ entry.coordinate[1].toFixed(6) }} /
              経度 {{ entry.coordinate[0].toFixed(6) }}
            </span>
          </li>
        </ul>
      </template>
      <template v-else-if="selectedStation">
        <form
          v-if="editorMode === 'station' && stationTool !== 'delete'"
          class="station-name-form"
          @submit.prevent="saveStationName"
        >
          <label for="station-name-input">
            {{ selectedStationIds.size > 1 ? "選択したマーカーの駅名" : "駅名設定" }}
          </label>
          <input
            id="station-name-input"
            v-model="stationNameInput"
            type="text"
            class="station-name-input"
          />
          <button
            type="submit"
            class="station-name-save"
            :disabled="
              !stationNameInput.trim() ||
              stationNameInput.trim() === selectedStation.station.name
            "
          >
            駅名を保存
          </button>
        </form>
        <h3 v-else class="station-panel__name">
          {{ selectedStation.station.name }}
        </h3>
        <dl class="station-info">
          <dt>設置状態</dt>
          <dd>
            {{
              pendingDeletionIds.has(selectedStation.station.id)
                ? "仮削除"
                : selectedStation.station.placement === "existing"
                  ? "既設駅"
                  : selectedStation.station.placement === "draft"
                    ? "仮設置"
                    : "新設駅"
            }}
          </dd>
          <dt>緯度</dt>
          <dd>{{ selectedStation.coordinate[1].toFixed(6) }}</dd>
          <dt>経度</dt>
          <dd>{{ selectedStation.coordinate[0].toFixed(6) }}</dd>
          <template v-if="editorMode === 'station' && selectedStationIds.size > 1">
            <dt>統合マーカー数</dt>
            <dd>{{ selectedStationIds.size }}</dd>
          </template>
        </dl>
        <div v-if="editorMode === 'route'" class="station-route-actions">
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
      </template>
        <div
          v-if="canMergeSelectedStations || canSplitSelectedStation"
          class="station-route-actions"
        >
          <button
            v-if="canMergeSelectedStations"
            type="button"
            class="station-route-button station-editor-tool--place"
            @click="startStationMerge"
          >
            選択中の駅を統合
          </button>
          <button
            v-else-if="canSplitSelectedStation"
            type="button"
            class="station-route-button station-route-button--neutral"
            @click="splitSelectedStation"
          >
            選択中の駅を分割
          </button>
        </div>
      <template v-if="editorMode === 'station'">
        <template v-if="stationTool === 'place'">
          <div v-if="!selectedStation" class="station-editor-global-status">
            <strong>仮設置中：{{ draftStationIds.size }}駅</strong>
            <span>線路上をクリックして駅を追加</span>
          </div>
          <div class="station-route-actions">
            <button
              type="button"
              class="station-route-button station-route-button--start"
              :disabled="
                draftStationIds.size === 0 ||
                (selectedStation !== null && !stationNameInput.trim())
              "
              @click="resolveStationPlacement(true)"
            >
              {{
                selectedStation
                  ? "この駅の仮設置を確定する"
                  : "すべての仮設置を確定する"
              }}
            </button>
            <button
              type="button"
              class="station-route-button station-route-button--end"
              :disabled="draftStationIds.size === 0"
              @click="resolveStationPlacement(false)"
            >
              {{
                selectedStation
                  ? "この駅の仮設置をキャンセルする"
                  : "すべての仮設置をキャンセルする"
              }}
            </button>
          </div>
        </template>
        <template v-else-if="stationTool === 'delete'">
          <div v-if="!selectedStation" class="station-editor-global-status">
            <strong>仮削除中：{{ pendingDeletionIds.size }}駅</strong>
            <span>削除する駅をクリック</span>
          </div>
          <div class="station-route-actions">
            <button
              type="button"
              class="station-route-button station-route-button--end"
              :disabled="pendingDeletionIds.size === 0"
              @click="resolveStationDeletion(true)"
            >
              {{
                selectedStation
                  ? "この駅の仮削除を確定する"
                  : "すべての仮削除を確定する"
              }}
            </button>
            <button
              type="button"
              class="station-route-button station-route-button--neutral"
              :disabled="pendingDeletionIds.size === 0"
              @click="resolveStationDeletion(false)"
            >
              {{
                selectedStation
                  ? "この駅の仮削除をキャンセルする"
                  : "すべての仮削除をキャンセルする"
              }}
            </button>
          </div>
        </template>
      </template>
    </div>
  </aside>
  <StationMergeDialog
    v-if="pendingStationMerge"
    :names="pendingStationMerge.names"
    @confirm="confirmStationMerge"
    @cancel="cancelStationMerge"
  />
  </main>
</template>