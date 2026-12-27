import { createApp } from "vue";

import { setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import workerUrl
  from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

import App from "./App.vue";
import "./style.css";

setWorkerUrl(workerUrl);

createApp(App).mount("#app");