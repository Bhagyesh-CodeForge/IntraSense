import { useEffect, useRef, useState } from 'react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, NavigationControl, Popup, setWorkerUrl, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { commuterRoutes, type CommuterRoute } from '../data/commuter'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)
const routeSource = 'landing-illustrative-routes'
const stopSource = 'landing-illustrative-stops'
const routeLayer = 'landing-route-lines'
const stopLayer = 'landing-route-stops'
const labelLayer = 'landing-route-stop-labels'
const routeColors: Record<CommuterRoute['id'], string> = { A: '#00685f', B: '#4b41e1', C: '#545c72' }

export default function LandingHeroMap() {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const readyRef = useRef(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [selectedRoute, setSelectedRoute] = useState<CommuterRoute['id'] | null>(null)

  useEffect(() => {
    if (!container.current) return
    const map = new MapLibreMap({
      container: container.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [73.79, 18.632],
      zoom: 10.8,
      attributionControl: false,
    })
    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')

    const onError = () => {
      if (!readyRef.current) setStatus('unavailable')
    }
    const onLoad = () => {
      const routes = commuterRoutes.map((route) => ({
        type: 'Feature' as const,
        properties: { routeId: route.id },
        geometry: { type: 'LineString' as const, coordinates: route.stops.map((stop) => stop.coordinates) },
      }))
      const stops = commuterRoutes.flatMap((route) => route.stops.map((stop, index) => ({
        type: 'Feature' as const,
        properties: { routeId: route.id, name: stop.name, order: index + 1 },
        geometry: { type: 'Point' as const, coordinates: stop.coordinates },
      })))
      map.addSource(routeSource, { type: 'geojson', data: { type: 'FeatureCollection', features: routes } })
      map.addSource(stopSource, { type: 'geojson', data: { type: 'FeatureCollection', features: stops } })
      map.addLayer({
        id: routeLayer,
        type: 'line',
        source: routeSource,
        paint: {
          'line-color': ['match', ['get', 'routeId'], 'A', routeColors.A, 'B', routeColors.B, routeColors.C],
          'line-width': 3.5,
          'line-opacity': 0.86,
        },
      })
      map.addLayer({
        id: stopLayer,
        type: 'circle',
        source: stopSource,
        paint: {
          'circle-radius': 4,
          'circle-color': ['match', ['get', 'routeId'], 'A', routeColors.A, 'B', routeColors.B, routeColors.C],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.8,
        },
      })
      map.addLayer({
        id: labelLayer,
        type: 'symbol',
        source: stopSource,
        minzoom: 10.3,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 10,
          'text-offset': [0, 1.15],
          'text-anchor': 'top',
          'text-allow-overlap': false,
          'text-ignore-placement': false,
        },
        paint: {
          'text-color': '#213145',
          'text-halo-color': '#ffffff',
          'text-halo-width': 1.5,
        },
      })
      const positions = commuterRoutes.flatMap((route) => route.stops.map((stop) => stop.coordinates))
      const bounds = positions.reduce((result, position) => result.extend(position), new LngLatBounds(positions[0], positions[0]))
      map.fitBounds(bounds, { padding: 32, maxZoom: 11.5, duration: 0 })
      readyRef.current = true
      setStatus('ready')
    }
    const onStopClick = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]
      if (!feature || feature.geometry.type !== 'Point') return
      const properties = feature.properties ?? {}
      const name = typeof properties.name === 'string' ? properties.name : 'Illustrative stop'
      const routeId = typeof properties.routeId === 'string' ? properties.routeId : ''
      const route = commuterRoutes.find((item) => item.id === routeId)
      const content = document.createElement('div')
      content.className = 'landing-map-popup'
      const stopName = document.createElement('strong')
      stopName.textContent = name
      const note = document.createElement('span')
      note.textContent = route ? `Route ${route.id} · illustrative stop` : 'Illustrative stop'
      content.append(stopName, note)
      popupRef.current?.remove()
      popupRef.current = new Popup({ closeButton: true, offset: 9 }).setLngLat(event.lngLat).setDOMContent(content).addTo(map)
    }
    map.on('error', onError)
    map.once('load', onLoad)
    map.on('click', stopLayer, onStopClick)
    map.on('mouseenter', stopLayer, () => { map.getCanvas().style.cursor = 'pointer' })
    map.on('mouseleave', stopLayer, () => { map.getCanvas().style.cursor = '' })
    const resizeObserver = new ResizeObserver(() => map.resize())
    resizeObserver.observe(container.current)

    return () => {
      resizeObserver.disconnect()
      map.off('error', onError)
      map.off('click', stopLayer, onStopClick)
      popupRef.current?.remove()
      popupRef.current = null
      map.remove()
      mapRef.current = null
      readyRef.current = false
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map?.isStyleLoaded() || !map.getLayer(routeLayer)) return
    const filter = selectedRoute ? ['==', ['get', 'routeId'], selectedRoute] : null
    map.setFilter(routeLayer, filter as never)
    map.setFilter(stopLayer, filter as never)
    map.setFilter(labelLayer, filter as never)
  }, [selectedRoute, status])

  return <section className="network-card" aria-label="Illustrative PCMC transit map">
    <div className="network-topline"><span><i/>PUNE · PCMC CORRIDOR</span><b>Illustrative network</b></div>
    <div className="landing-hero-map-wrap">
      <div ref={container} className="landing-hero-map" role="application" aria-label="Interactive MapLibre map with illustrative PCMC routes and stops" />
      {status === 'unavailable' && <div className="landing-map-fallback" role="status"><WaypointsIcon/><strong>Illustrative PCMC Mobility Network</strong><span>The interactive map is unavailable right now. The rest of the page and route links remain available.</span></div>}
      <span className="landing-map-title">Illustrative PCMC Mobility Network</span>
    </div>
    <div className="landing-route-legend" aria-label="Illustrative route visibility"><button className={`show-all-routes ${selectedRoute === null ? 'selected' : ''}`} onClick={() => setSelectedRoute(null)} aria-pressed={selectedRoute === null}>All Routes</button>{commuterRoutes.map((route) => <button key={route.id} className={selectedRoute === route.id ? 'selected' : ''} onClick={() => setSelectedRoute((current) => current === route.id ? null : route.id)} aria-pressed={selectedRoute === route.id}><i style={{ backgroundColor: routeColors[route.id] }}/><span>Route {route.id}</span></button>)}</div>
    <div className="network-caption"><span>Route lines and stops · illustrative synthetic data</span><span>Shared Auto · E-rickshaw · Minibus · Shuttle</span></div>
  </section>
}

function WaypointsIcon() {
  return <span className="landing-fallback-mark" aria-hidden="true">PCMC</span>
}
