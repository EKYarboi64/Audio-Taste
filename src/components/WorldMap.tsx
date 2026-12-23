"use client";
import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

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

/**
 * The flat MapLibre world map: countries shaded by record count, plus markers for continent-level placements.
 * Clicking a place with records calls onSelect; selectedId gets an outline.
 */
export function WorldMap({
  counts,
  selectedId,
  onSelect,
}: {
  counts: PlaceCount[];
  selectedId: string | null;
  onSelect: (placeId: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [failed, setFailed] = useState(false);
  // Read through refs so new counts, a new callback or a new selection never rebuild the map
  // (that would reset the camera every time a filter is applied).
  const onSelectRef = useRef(onSelect);
  const selectedRef = useRef(selectedId);
  const countsRef = useRef(counts);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    selectedRef.current = selectedId;
    const map = mapRef.current;
    if (map?.getLayer("country-selected")) map.setFilter("country-selected", selectedFilter(selectedId));
  }, [selectedId]);

  useEffect(() => {
    countsRef.current = counts;
    // Before the map is ready, the load handlers below pick up countsRef instead.
    if (mapRef.current) applyCounts(mapRef.current, counts);
  }, [counts]);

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
        // Flat Web Mercator (MapLibre's default). Open on the inhabited world; maxBounds keeps the view
        // inside the map at every zoom (no empty space past the edges, and it sets the lowest zoom to match),
        // and cuts off Antarctica, which Mercator inflates. Its longitudes sit just inside ±180: MapLibre's Mercator
        // constrain wraps -180 and 180 to the same point, reads the range as zero wide, zooms to Infinity and throws.
        bounds: [[-170, -56], [180, 78]],
        maxBounds: [[-179.9999, -60], [179.9999, 85]],
        renderWorldCopies: false,
        attributionControl: { compact: true },
      });
      map = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      m.on("error", (e) => console.warn("map error", e.error));

      m.on("style.load", () => {
        if (!map) return;
        map.addSource("countries", { type: "geojson", data: "/geo/countries.geojson", promoteId: "id" });
        map.addLayer({
          id: "country-fill",
          type: "fill",
          source: "countries",
          paint: { "fill-color": fillColor(countsRef.current), "fill-opacity": 0.75 },
        }, firstSymbolLayer(map));
        map.addLayer({
          id: "country-selected",
          type: "line",
          source: "countries",
          filter: selectedFilter(selectedRef.current),
          paint: { "line-color": "#064e3b", "line-width": 2 },
        }, firstSymbolLayer(map));
        map.on("sourcedata", function setCounts(e) {
          if (!map || e.sourceId !== "countries" || !map.isSourceLoaded("countries")) return;
          map.off("sourcedata", setCounts);
          setCountryStates(map, countsRef.current);
        });

        // Records placed only at continent/sub-continent level (e.g. "Europe").
        map.addSource("place-markers", { type: "geojson", data: markerData(countsRef.current) });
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
        // Everything applyCounts touches now exists.
        mapRef.current = map;

        // Markers sit above the country fill, so a marker click wins over the country underneath.
        map.on("click", (e) => {
          if (!map) return;
          const [f] = map.queryRenderedFeatures(e.point, { layers: ["place-markers", "country-fill"] });
          if (!f) return;
          if (f.layer.id === "place-markers") {
            onSelectRef.current(String(f.properties.id));
          } else if (((f.state as { count?: number })?.count ?? 0) > 0 && f.id != null) {
            onSelectRef.current(String(f.id));
          }
        });
        map.on("mousemove", (e) => {
          if (!map) return;
          const [f] = map.queryRenderedFeatures(e.point, { layers: ["place-markers", "country-fill"] });
          const clickable = !!f && (f.layer.id === "place-markers" || ((f.state as { count?: number })?.count ?? 0) > 0);
          map.getCanvas().style.cursor = clickable ? "pointer" : "";
        });
      });
    })().catch((e) => {
      console.error(e);
      setFailed(true);
    });

    return () => {
      cancelled = true;
      mapRef.current = null;
      map?.remove();
    };
  }, []);

  if (failed) return <p className="p-4 text-sm text-red-600">The map couldn&apos;t load (WebGL may be unavailable). Use the list instead.</p>;
  return <div ref={container} className="h-full w-full" aria-label="World map of your records by country" role="region" />;
}

/** Re-shade the map for new counts (e.g. after a year filter is applied) without rebuilding the map. */
function applyCounts(map: MapLibreMap, counts: PlaceCount[]) {
  map.setPaintProperty("country-fill", "fill-color", fillColor(counts));
  (map.getSource("place-markers") as GeoJSONSource | undefined)?.setData(markerData(counts));
  // If the countries GeoJSON is still loading, the sourcedata handler sets states once it lands.
  if (map.isSourceLoaded("countries")) setCountryStates(map, counts);
}

function setCountryStates(map: MapLibreMap, counts: PlaceCount[]) {
  // Clear first, so countries with no records under the new filter go blank.
  map.removeFeatureState({ source: "countries" });
  for (const c of counts) {
    if (c.level === "country") map.setFeatureState({ source: "countries", id: c.place_id }, { count: c.record_count });
  }
}

function fillColor(counts: PlaceCount[]): ExpressionSpecification {
  const max = Math.max(1, ...counts.filter((c) => c.level === "country").map((c) => c.record_count));
  // interpolate needs strictly ascending stops, so a max of 1 nudges the top stop up.
  return [
    "interpolate", ["linear"], ["coalesce", ["feature-state", "count"], 0],
    0, "rgba(0,0,0,0)",
    1, "#a7f3d0",
    Math.max(max, 1.0001), "#047857",
  ];
}

function markerData(counts: PlaceCount[]) {
  return {
    type: "FeatureCollection" as const,
    features: counts
      .filter((c) => c.level !== "country" && c.lat != null && c.lng != null)
      .map((c) => ({
        type: "Feature" as const,
        properties: { id: c.place_id, name: c.name, count: c.record_count },
        geometry: { type: "Point" as const, coordinates: [c.lng!, c.lat!] as [number, number] },
      })),
  };
}

function selectedFilter(id: string | null): FilterSpecification {
  return ["==", ["id"], id ?? ""];
}

/** Insert fills under the basemap's labels so country names stay readable. */
function firstSymbolLayer(map: MapLibreMap): string | undefined {
  return map.getStyle().layers.find((l) => l.type === "symbol")?.id;
}
