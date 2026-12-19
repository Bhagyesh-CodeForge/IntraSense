import { useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import { AttributionControl, Map as MapLibreMap, Marker, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./DriverActiveMap.css";

setWorkerUrl(workerUrl);

const routeSourceId = "driver-recorded-gps-route";
const routeLayerId = "driver-recorded-gps-route-line";
const emptyRoute: GeoJSON.FeatureCollection<GeoJSON.LineString> = { type: "FeatureCollection", features: [] };
const defaultCenter: [number, number] = [73.8567, 18.5204];

export type DriverGpsFix = { lat: number; lon: number; accuracy: number | null };

export default function DriverActiveMap({
  position,
  path,
  gpsState,
}: {
  position: DriverGpsFix | null;
  path: [number, number][];
  gpsState: "waiting" | "ready" | "weak" | "error";
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const followingRef = useRef(true);
  const pathRef = useRef(path);
  const positionRef = useRef(position);
  const [mapError, setMapError] = useState("");
  const [mapReady, setMapReady] = useState(false);
  const [following, setFollowing] = useState(true);

  useEffect(() => { pathRef.current = path; }, [path]);
  useEffect(() => { positionRef.current = position; }, [position]);

  useEffect(() => {
    const element = mapElement.current;
    if (!element) return;

    const initialPosition = positionRef.current;
    const map = new MapLibreMap({
      container: element,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: initialPosition ? [initialPosition.lon, initialPosition.lat] : defaultCenter,
      zoom: 13,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");

    const markerElement = document.createElement("div");
    markerElement.className = "driver-gps-marker";
    markerElement.setAttribute("aria-label", "Current GPS position");
    const marker = new Marker({ element: markerElement, anchor: "center" });
    markerRef.current = marker;
    if (initialPosition) marker.setLngLat([initialPosition.lon, initialPosition.lat]).addTo(map);

    const handleError = (event: { error?: unknown }) => {
      if (!map.isStyleLoaded()) setMapError("The map could not load. Check your internet connection and try again.");
      console.warn("[INTRASENSE driver map] MapLibre error", event.error ?? event);
    };
    const stopFollowingOnUserGesture = (event: { originalEvent?: Event }) => {
      if (!event.originalEvent) return;
      followingRef.current = false;
      setFollowing(false);
    };
    map.on("error", handleError);
    map.on("dragstart", stopFollowingOnUserGesture);
    map.on("zoomstart", stopFollowingOnUserGesture);

    map.once("load", () => {
      setMapError("");
      if (!map.getSource(routeSourceId)) map.addSource(routeSourceId, { type: "geojson", data: emptyRoute });
      if (!map.getLayer(routeLayerId)) map.addLayer({
        id: routeLayerId,
        type: "line",
        source: routeSourceId,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#00685f", "line-width": 5, "line-opacity": 0.9 },
      });
      setMapReady(true);
      map.resize();
      const current = positionRef.current;
      if (current) marker.setLngLat([current.lon, current.lat]).addTo(map);
      const coordinates = pathRef.current;
      if (coordinates.length >= 2) {
        const source = map.getSource(routeSourceId) as GeoJSONSource | undefined;
        source?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
      }
    });

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(element);
    const resizeFrame = window.requestAnimationFrame(() => map.resize());
    map.once("style.load", () => map.resize());

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(resizeFrame);
      map.off("error", handleError);
      map.off("dragstart", stopFollowingOnUserGesture);
      map.off("zoomstart", stopFollowingOnUserGesture);
      marker.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource(routeSourceId) as GeoJSONSource | undefined;
    if (path.length >= 2) {
      source?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: path } });
    } else {
      source?.setData(emptyRoute);
    }
  }, [mapReady, path]);

  useEffect(() => {
    if (!position) return;
    const coordinates: [number, number] = [position.lon, position.lat];
    markerRef.current?.setLngLat(coordinates);
    const map = mapRef.current;
    if (!map || !followingRef.current) return;
    if (!markerRef.current?.getElement().isConnected) markerRef.current?.addTo(map);
    map.easeTo({ center: coordinates, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), duration: 350, essential: true });
  }, [position]);

  function recenter() {
    if (!position || !mapRef.current) return;
    followingRef.current = true;
    setFollowing(true);
    mapRef.current.easeTo({ center: [position.lon, position.lat], zoom: mapRef.current.getZoom(), duration: 400, essential: true });
  }

  const locationMessage = gpsState === "error"
    ? position ? "GPS unavailable · showing last valid fix" : "Location unavailable · no GPS fix received"
    : gpsState === "weak" ? "GPS accuracy is low · waiting for a better fix"
      : gpsState === "waiting" && !position ? "Waiting for your first GPS fix"
        : "Live GPS position";

  return <section className="driver-map-card" aria-label="Live trip map">
    <div className="driver-map-heading"><div><strong>Trip map</strong><span>{locationMessage}</span></div>
      {position && <button type="button" className="driver-map-recenter" onClick={recenter} aria-label="Recenter map on current GPS position" title="Recenter on current position"><LocateFixed size={16}/><span>{following ? "Following" : "Recenter"}</span></button>}
    </div>
    <div className="driver-map-viewport">
      <div ref={mapElement} className="driver-map-canvas" role="application" aria-label="Interactive map showing the actual GPS position and recorded trip path" />
      {!mapReady && !mapError && <div className="driver-map-state"><MapPin size={19}/><span>Loading map…</span></div>}
      {mapError && <div className="driver-map-error" role="status"><MapPin size={19}/><span>{mapError}</span></div>}
      {!position && gpsState !== "ready" && <div className="driver-map-gps-notice" role="status">{locationMessage}</div>}
    </div>
    <div className="driver-coordinates">{position ? <><span>{position.lat.toFixed(5)}, {position.lon.toFixed(5)}</span><span>Reported accuracy {position.accuracy === null ? "unknown" : `${Math.round(position.accuracy)} m`}</span></> : <span>{gpsState === "error" ? "No valid coordinates available" : "Coordinates will appear when GPS provides a valid fix"}</span>}</div>
  </section>;
}
