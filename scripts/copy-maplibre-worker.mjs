// Copies MapLibre's web worker into public/ so the browser can load it at /vendor/maplibre-gl-worker.mjs.
// MapLibre looks for the worker next to its own bundled chunk, where Turbopack never puts it, so
// Globe.tsx points it here with setWorkerUrl. Runs on postinstall to stay in step with the installed version.
import { cpSync, mkdirSync } from "node:fs";

mkdirSync("public/vendor", { recursive: true });
cpSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/vendor/maplibre-gl-worker.mjs");
