import { useEffect, useMemo, useRef, useState } from 'react'
import { Layers2, LocateFixed, MapPinned } from 'lucide-react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { NetworkRoute, NetworkStop } from '../../data/networkApi'

setWorkerUrl(workerUrl)

type Props = { routes: NetworkRoute[]; stops: NetworkStop[]; loading: boolean; error: string }

function routeGeoJson(routes: NetworkRoute[]) {
  return { type: 'FeatureCollection' as const, features: routes.flatMap((route, index) => {
    const coordinates = (route.centerline ?? []).map(point => [point[1], point[0]] as [number, number])
    if (coordinates.length < 2) return []
    return [{ type: 'Feature' as const, properties: { id: route.route_id ?? `R${index + 1}` }, geometry: { type: 'LineString' as const, coordinates } }]
  }) }
}

function stopGeoJson(stops: NetworkStop[]) {
  return { type: 'FeatureCollection' as const, features: stops.flatMap((stop, index) => {
    if (typeof stop.lat !== 'number' || typeof stop.lon !== 'number') return []
    return [{ type: 'Feature' as const, properties: { id: stop.stop_candidate_id ?? `STOP-${index}` }, geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] as [number, number] } }]
  }) }
}

export default function MobilityMap({ routes, stops, loading, error }: Props) {
  const mapElement = useRef<HTMLDivElement>(null)
  const mapFrame = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const [routesVisible, setRoutesVisible] = useState(true)
  const [stopsVisible, setStopsVisible] = useState(true)
  const [mapReady, setMapReady] = useState(false)
  const routeData = useMemo(() => routeGeoJson(routes), [routes])
  const stopData = useMemo(() => stopGeoJson(stops), [stops])

  useEffect(() => {
    if (!mapElement.current) return
    const map = new MapLibreMap({ container: mapElement.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [73.8567, 18.5204], zoom: 11.5, attributionControl: false })
    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: true }), 'top-right')
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    const onLoad = () => {
      map.addSource('overview-routes', { type: 'geojson', data: routeData })
      map.addLayer({ id: 'overview-route-lines', type: 'line', source: 'overview-routes', paint: { 'line-color': '#26b5a3', 'line-width': 4, 'line-opacity': .9 } })
      map.addSource('overview-stops', { type: 'geojson', data: stopData })
      map.addLayer({ id: 'overview-stop-points', type: 'circle', source: 'overview-stops', paint: { 'circle-radius': 6, 'circle-color': '#5550d9', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      map.on('click', 'overview-stop-points', event => {
        const feature = event.features?.[0]
        const id = feature?.properties?.id
        if (typeof id !== 'string') return
        popupRef.current?.remove()
        popupRef.current = new Popup({ closeButton: true }).setLngLat(event.lngLat).setText(id).addTo(map)
      })
      setMapReady(true)
    }
    map.on('load', onLoad)
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(mapFrame.current ?? mapElement.current)
    const frame = requestAnimationFrame(() => map.resize())
    return () => { cancelAnimationFrame(frame); observer.disconnect(); popupRef.current?.remove(); map.off('load', onLoad); map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    if (!mapReady) return
    const routeSource = mapRef.current?.getSource('overview-routes') as GeoJSONSource | undefined
    const stopSource = mapRef.current?.getSource('overview-stops') as GeoJSONSource | undefined
    routeSource?.setData(routeData)
    stopSource?.setData(stopData)
    if (mapRef.current?.getLayer('overview-route-lines')) mapRef.current.setLayoutProperty('overview-route-lines', 'visibility', routesVisible ? 'visible' : 'none')
    if (mapRef.current?.getLayer('overview-stop-points')) mapRef.current.setLayoutProperty('overview-stop-points', 'visibility', stopsVisible ? 'visible' : 'none')
  }, [routeData, stopData, mapReady, routesVisible, stopsVisible])

  function resetView() {
    const points = routes.flatMap(route => (route.centerline ?? []).map(point => [point[1], point[0]] as [number, number]))
    const stopPoints = stops.flatMap(stop => typeof stop.lat === 'number' && typeof stop.lon === 'number' ? [[stop.lon, stop.lat] as [number, number]] : [])
    const bounds = [...points, ...stopPoints].reduce((value, point) => value.extend(point), new LngLatBounds())
    if (points.length || stopPoints.length) mapRef.current?.fitBounds(bounds, { padding: 60, maxZoom: 12, duration: 400 })
    else mapRef.current?.flyTo({ center: [73.8567, 18.5204], zoom: 11.5, duration: 400 })
  }

  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div><div className="font-display text-base font-semibold text-slate-900">Pune Mobility Network</div><div className="mt-0.5 text-xs text-slate-500">Persisted API routes and stop candidates</div></div>
      <div className="flex gap-2">
        <button type="button" aria-pressed={routesVisible} onClick={() => setRoutesVisible(value => !value)} className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[10px] font-semibold"><Layers2 size={14}/>Routes</button>
        <button type="button" aria-pressed={stopsVisible} onClick={() => setStopsVisible(value => !value)} className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[10px] font-semibold"><MapPinned size={14}/>Stops</button>
        <button type="button" onClick={resetView} className="grid size-8 place-items-center rounded-md border" aria-label="Reset map view"><LocateFixed size={15}/></button>
      </div>
    </div>
    <div ref={mapFrame} className="relative h-[360px] w-full bg-slate-900 sm:h-[480px] lg:h-[580px]">
      <div ref={mapElement} className="absolute inset-0" role="application" aria-label="API route and stop map" />
      {loading && <div className="absolute inset-0 grid place-items-center bg-slate-950/70 text-xs text-white">Loading API routes and stops…</div>}
      {error && <div className="absolute inset-0 grid place-items-center bg-slate-950/85 p-6 text-center text-xs text-red-200" role="alert">API error: {error}</div>}
      {!loading && !error && !routes.length && !stops.length && <div className="absolute inset-0 grid place-items-center bg-slate-950/70 text-xs text-white">No routes or stops returned by the API.</div>}
    </div>
  </section>
}
