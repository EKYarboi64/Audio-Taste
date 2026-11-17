"use client";
import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibreMap } from "maplibre-gl";

export type PlaceCount = {
  place_id: string;
  level: "continent" | "country" | "region" | "city";
  name: string;
  lat: number | null;
  lng: number | null;
  record_count: number;
};

// Free vector basemap, no API key. Borders and labels refine as you zoom, loading only tiles in view.
const BASEMAP = "https://tiles.openfreemap.org/styles/positron";

/** The MapLibre globe: countries shaded by record count, plus markers for continent-level placements. */
export function Globe({ counts }: { counts: PlaceCount[] }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    let map: MapLibreMap | undefined;
    let cancelled = false;

    (async () => {
      const maplibregl = await import("maplibre-gl");
      if (cancelled || !container.current) return;
      // MapLibre would look for its worker beside the bundled chunk, where it doesn't exist.
      // scripts/copy-maplibre-worker.mjs puts it in public/vendor on install.
      maplibregl.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
      const m = new maplibregl.Map({
        container: container.current,
        style: BASEMAP,
        center: [10, 25],
        zoom: 1.4,
        attributionControl: { compact: true },
      });
      map = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      m.on("error", (e) => console.warn("map error", e.error));

      m.on("style.load", () => {
        if (!map) return;
        map.setProjection({ type: "globe" });

        const max = Math.max(1, ...counts.filter((c) => c.level === "country").map((c) => c.record_count));
        map.addSource("countries", { type: "geojson", data: "/geo/countries.geojson", promoteId: "id" });
        map.addLayer({
          id: "country-fill",
          type: "fill",
          source: "countries",
          paint: {
            "fill-color": [
              "interpolate", ["linear"], ["coalesce", ["feature-state", "count"], 0],
              0, "rgba(0,0,0,0)",
              1, "#a7f3d0",
              max, "#047857",
            ],
            "fill-opacity": 0.75,
          },
        }, firstSymbolLayer(map));
        map.on("sourcedata", function setCounts(e) {
          if (!map || e.sourceId !== "countries" || !map.isSourceLoaded("countries")) return;
          map.off("sourcedata", setCounts);
          for (const c of counts) {
            if (c.level === "country") map.setFeatureState({ source: "countries", id: c.place_id }, { count: c.record_count });
          }
        });

        // Records placed only at continent/sub-continent level (e.g. "Europe").
        map.addSource("place-markers", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: counts
              .filter((c) => c.level !== "country" && c.lat != null && c.lng != null)
              .map((c) => ({
                type: "Feature" as const,
                properties: { name: c.name, count: c.record_count },
                geometry: { type: "Point" as const, coordinates: [c.lng!, c.lat!] },
              })),
          },
        });
        map.addLayer({
          id: "place-markers",
          type: "circle",
          source: "place-markers",
          paint: {
            "circle-color": "#f59e0b",
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 1.5,
            "circle-radius": ["interpolate", ["linear"], ["get", "count"], 1, 6, 50, 18],
          },
        });

        const popup = new maplibregl.Popup({ closeButton: false });
        map.on("click", "country-fill", (e) => {
          const f = e.features?.[0];
          if (!f || !map) return;
          const n = (f.state as { count?: number })?.count ?? 0;
          popup.setLngLat(e.lngLat).setText(`${f.properties.name}: ${n} record${n === 1 ? "" : "s"}`).addTo(map);
        });
        map.on("click", "place-markers", (e) => {
          const f = e.features?.[0];
          if (!f || !map) return;
          popup.setLngLat(e.lngLat).setText(`${f.properties.name}: ${f.properties.count} records`).addTo(map);
        });
      });
    })().catch((e) => {
      console.error(e);
      setFailed(true);
    });

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [counts]);

  if (failed) return <p className="p-4 text-sm text-red-600">The globe couldn&apos;t load (WebGL may be unavailable). Use the list instead.</p>;
  return <div ref={container} className="h-full w-full" aria-label="Globe of your records by country" role="region" />;
}

/** Insert fills under the basemap's labels so country names stay readable. */
function firstSymbolLayer(map: MapLibreMap): string | undefined {
  return map.getStyle().layers.find((l) => l.type === "symbol")?.id;
}
