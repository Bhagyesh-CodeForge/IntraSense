import { useEffect, useRef } from 'react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { commuterRoutes, commuterVehicles, type CommuterRoute } from '../../data/commuter'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)
const sourceId = 'commuter-route-data'
const linesId = 'commuter-route-lines'
const stopsId = 'commuter-route-stops'
const vehiclesId = 'commuter-demo-vehicles'

export default function CommuterMap({ selectedRoute, selectedVehicle, onVehicleSelect, visibleRouteIds, visibleVehicleIds, viewMode = 'all', mini = false }: {
  selectedRoute?: CommuterRoute | null; selectedVehicle?: string | null
  onVehicleSelect?: (id: string) => void; visibleRouteIds?: string[]; visibleVehicleIds?: string[]
  viewMode?: 'all' | 'routes' | 'vehicles'; mini?: boolean
}) {
  const element = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const locationMarker = useRef<Marker | null>(null)
  const markerCallback = useRef(onVehicleSelect)
  useEffect(() => { markerCallback.current = onVehicleSelect }, [onVehicleSelect])

  useEffect(() => {
    if (!element.current) return
    const instance = new MapLibreMap({ container: element.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [73.795, 18.632], zoom: mini ? 11.4 : 12.6, attributionControl: false })
    map.current = instance
    instance.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    if (!mini) instance.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    instance.on('load', () => {
      const routeFeatures = commuterRoutes.map((route) => ({ type: 'Feature' as const, properties: { routeId: route.id, color: route.color }, geometry: { type: 'LineString' as const, coordinates: route.stops.map((s) => s.coordinates) } }))
      const stopFeatures = commuterRoutes.flatMap((route) => route.stops.map((s, i) => ({ type: 'Feature' as const, properties: { routeId: route.id, label: s.name, index: i }, geometry: { type: 'Point' as const, coordinates: s.coordinates } })))
      const vehicleFeatures = commuterVehicles.map((v) => ({ type: 'Feature' as const, properties: { id: v.id, routeId: v.routeId, category: v.type }, geometry: { type: 'Point' as const, coordinates: v.coordinates } }))
      instance.addSource(sourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [...routeFeatures, ...stopFeatures, ...vehicleFeatures] } })
      instance.addLayer({ id: linesId, type: 'line', source: sourceId, filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.85 } })
      instance.addLayer({ id: stopsId, type: 'circle', source: sourceId, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-width': 2, 'circle-stroke-color': '#087f73' } })
      instance.addLayer({ id: vehiclesId, type: 'circle', source: sourceId, filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'id']], paint: { 'circle-radius': 9, 'circle-color': ['match', ['get', 'category'], 'Shared Auto', '#087f73', 'E-rickshaw', '#d14e7e', 'Minibus', '#5148c9', '#b36b16'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } })
      instance.on('click', vehiclesId, (event: MapLayerMouseEvent) => {
        const id = event.features?.[0]?.properties?.id
        if (typeof id === 'string') markerCallback.current?.(id)
      })
      instance.on('mouseenter', vehiclesId, () => { instance.getCanvas().style.cursor = 'pointer' })
      instance.on('mouseleave', vehiclesId, () => { instance.getCanvas().style.cursor = '' })
    })
    if (!mini && navigator.geolocation) navigator.geolocation.getCurrentPosition((position) => {
      if (map.current !== instance) return
      const node = document.createElement('div'); node.className = 'commuter-location-marker'; node.setAttribute('aria-label','Your current location')
      locationMarker.current = new Marker({ element: node }).setLngLat([position.coords.longitude, position.coords.latitude]).addTo(instance)
    }, () => undefined, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 })
    const locate = () => {
      if (!navigator.geolocation) return
      navigator.geolocation.getCurrentPosition((position) => instance.easeTo({ center: [position.coords.longitude, position.coords.latitude], zoom: Math.max(instance.getZoom(), 13), duration: 500 }), () => undefined, { timeout: 8000, maximumAge: 60000 })
    }
    window.addEventListener('commuter-locate', locate)
    const observer = new ResizeObserver(() => instance.resize())
    observer.observe(element.current)
    return () => { window.removeEventListener('commuter-locate', locate); observer.disconnect(); locationMarker.current?.remove(); locationMarker.current = null; instance.remove(); map.current = null }
  }, [mini])

  useEffect(() => {
    const instance = map.current
    if (!instance) return
    const update = () => {
      if (!instance.isStyleLoaded() || !instance.getSource(sourceId)) return
      const routeIds = selectedRoute ? [selectedRoute.id] : visibleRouteIds ?? commuterRoutes.map((r) => r.id)
      const routeFilter = ['in', ['get', 'routeId'], ['literal', routeIds]]
      const mode = viewMode
      instance.setFilter(linesId, mode === 'vehicles' ? ['==', ['get','routeId'], '__none__'] : routeFilter as never)
      instance.setFilter(stopsId, mode === 'vehicles' ? ['==', ['get','routeId'], '__none__'] : ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'id']], routeFilter] as never)
      const vehicleRouteFilter = mode === 'vehicles' ? ['has', 'id'] : routeFilter
      const vehicleFilter = ['all', ['==', ['geometry-type'], 'Point'], ['has', 'id'], vehicleRouteFilter, ['in', ['get','id'], ['literal', visibleVehicleIds ?? commuterVehicles.map((v) => v.id)]]]
      instance.setFilter(vehiclesId, mode === 'routes' ? ['==', ['get','id'], '__none__'] as never : vehicleFilter as never)
      instance.setPaintProperty(vehiclesId, 'circle-radius', ['case', ['==', ['get','id'], selectedVehicle ?? ''], 12, 9])
      if (selectedRoute) {
        const coords = selectedRoute.stops.map((s) => s.coordinates)
        const bounds = coords.reduce((b, c) => b.extend(c), new LngLatBounds(coords[0], coords[0]))
        instance.fitBounds(bounds, { padding: mini ? 38 : 70, maxZoom: mini ? 12 : 13.6, duration: 450 })
      }
    }
    if (instance.isStyleLoaded()) update(); else instance.once('load', update)
  }, [selectedRoute, selectedVehicle, visibleRouteIds, visibleVehicleIds, viewMode, mini])
  return <div ref={element} className="commuter-map-canvas" role="application" aria-label={mini ? 'Illustrative route map' : 'Map showing illustrative routes and vehicle locations'} />
}
