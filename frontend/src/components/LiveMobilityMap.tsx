import { useEffect, useMemo, useRef, useState } from 'react'
import { Layers, LocateFixed, Minus, Plus } from 'lucide-react'
import { AttributionControl, Map as MapLibreMap, Marker, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { illustrativeCorridors } from '../data/maps/illustrativeCorridors'
import { illustrativeVehicles, type IllustrativeVehicleProperties } from '../data/maps/illustrativeVehicles'
import { sampleVehicleDetails, type Area, type VehicleType } from '../data/maps/liveMobilitySamples'

setWorkerUrl(workerUrl)

const corridorSourceId = 'live-mobility-sample-corridors'
const corridorLayerId = 'live-mobility-sample-corridor-lines'
const areaIdentifiers: Record<Exclude<Area, 'all'>, string[]> = {
  hinjawadi: ['DEMO-A17', 'DEMO-S09', 'DEMO-A31'],
  swargate: ['DEMO-A31', 'DEMO-E04'],
  hadapsar: ['DEMO-M22', 'DEMO-E04'],
}
const areaViews: Record<Area, { center: [number, number]; zoom: number }> = {
  all: { center: [73.8567, 18.5204], zoom: 11.5 },
  hinjawadi: { center: [73.813, 18.558], zoom: 12.5 },
  swargate: { center: [73.849, 18.524], zoom: 12.5 },
  hadapsar: { center: [73.871, 18.548], zoom: 12.5 },
}

const localityLabels: { name: string; coordinates: [number, number] }[] = [
  { name: 'Hinjawadi', coordinates: [73.74, 18.59] },
  { name: 'Wakad', coordinates: [73.77, 18.60] },
  { name: 'Shivajinagar', coordinates: [73.85, 18.53] },
  { name: 'Swargate', coordinates: [73.86, 18.50] },
  { name: 'Pune Station', coordinates: [73.88, 18.53] },
  { name: 'Hadapsar', coordinates: [73.93, 18.51] },
  { name: 'Kothrud', coordinates: [73.81, 18.51] },
]

const matchesSearch = (properties: IllustrativeVehicleProperties, search: string) => {
  const query = search.trim().toLowerCase()
  const details = sampleVehicleDetails[properties.identifier]
  return !query || `${properties.identifier} ${properties.vehicleType} ${details?.location ?? ''} ${details?.status ?? ''}`.toLowerCase().includes(query)
}

export default function LiveMobilityMap({
  area,
  enabledTypes,
  search,
  selectedVehicle,
  onSelectVehicle,
}: {
  area: Area
  enabledTypes: VehicleType[]
  search: string
  selectedVehicle: string
  onSelectVehicle: (identifier: string) => void
}) {
  const mapElement = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const localityMarkersRef = useRef<Marker[]>([])
  const vehicleMarkersRef = useRef(new Map<string, Marker>())
  const filteredVehicles = useMemo(() => illustrativeVehicles.features.filter(feature => {
    const areaMatches = area === 'all' || areaIdentifiers[area].includes(feature.properties.identifier)
    return areaMatches && enabledTypes.includes(feature.properties.vehicleType as VehicleType) && matchesSearch(feature.properties, search)
  }), [area, enabledTypes, search])
  const filteredVehiclesRef = useRef(filteredVehicles)
  const [corridorsVisible, setCorridorsVisible] = useState(true)
  const corridorsVisibleRef = useRef(corridorsVisible)
  const selectedVehicleRef = useRef(selectedVehicle)
  const onSelectVehicleRef = useRef(onSelectVehicle)
  const areaRef = useRef(area)

  useEffect(() => {
    filteredVehiclesRef.current = filteredVehicles
    corridorsVisibleRef.current = corridorsVisible
    selectedVehicleRef.current = selectedVehicle
    onSelectVehicleRef.current = onSelectVehicle
    areaRef.current = area
  }, [area, corridorsVisible, filteredVehicles, onSelectVehicle, selectedVehicle])

  useEffect(() => {
    if (!mapElement.current) return

    const map = new MapLibreMap({
      container: mapElement.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      ...areaViews.all,
      attributionControl: false,
    })
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    localityMarkersRef.current = localityLabels.map(({ name, coordinates }) => {
      const element = document.createElement('span')
      element.className = 'lm-locality-marker'
      element.textContent = name
      return new Marker({ element, anchor: 'center' }).setLngLat(coordinates).addTo(map)
    })

    const handleError = (event: { error: unknown }) => {
      console.error('[INTRASENSE live mobility map] error event', event.error ?? event)
    }
    map.on('error', handleError)
    map.on('load', () => {
      map.addSource(corridorSourceId, { type: 'geojson', data: illustrativeCorridors })
      map.addLayer({
        id: corridorLayerId,
        type: 'line',
        source: corridorSourceId,
        layout: { visibility: corridorsVisibleRef.current ? 'visible' : 'none' },
        paint: { 'line-color': '#00685f', 'line-width': 3, 'line-opacity': 0.75, 'line-dasharray': [2, 1.5] },
      })
      vehicleMarkersRef.current = new Map(illustrativeVehicles.features.map(feature => {
        const { identifier, vehicleType } = feature.properties
        const type = vehicleTypes.find(item => item.name === vehicleType)
        if (!type) throw new Error(`Unknown sample vehicle type: ${vehicleType}`)
        const coordinates: [number, number] = [feature.geometry.coordinates[0], feature.geometry.coordinates[1]]
        const element = document.createElement('button')
        element.type = 'button'
        element.className = `lm-vehicle-marker ${vehicleMarkerClasses[type.name]}`
        element.setAttribute('aria-label', `Select sample vehicle ${identifier}, ${vehicleType}`)
        element.title = `${identifier} · Illustrative sample`
        element.style.display = filteredVehiclesRef.current.some(item => item.properties.identifier === identifier) ? '' : 'none'
        element.classList.toggle('lm-vehicle-marker-selected', identifier === selectedVehicleRef.current)
        element.addEventListener('click', event => {
          event.stopPropagation()
          onSelectVehicleRef.current(identifier)
        })
        const marker = new Marker({ element, anchor: 'center' }).setLngLat(coordinates).addTo(map)
        return [identifier, marker]
      }))
      const currentArea = areaRef.current
      if (currentArea !== 'all') {
        const view = areaViews[currentArea]
        map.jumpTo({ center: view.center, zoom: view.zoom })
      }
      map.resize()
    })

    const observer = new ResizeObserver(() => map.resize())
    observer.observe(mapElement.current)
    return () => {
      observer.disconnect()
      localityMarkersRef.current.forEach(marker => marker.remove())
      localityMarkersRef.current = []
      vehicleMarkersRef.current.forEach(marker => marker.remove())
      vehicleMarkersRef.current.clear()
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const visibleIdentifiers = new Set(filteredVehicles.map(feature => feature.properties.identifier))
    vehicleMarkersRef.current.forEach((marker, identifier) => {
      const element = marker.getElement()
      element.style.display = visibleIdentifiers.has(identifier) ? '' : 'none'
      element.classList.toggle('lm-vehicle-marker-selected', identifier === selectedVehicle)
    })
    if (filteredVehicles.length && !filteredVehicles.some(feature => feature.properties.identifier === selectedVehicle)) {
      onSelectVehicle(filteredVehicles[0].properties.identifier)
    } else if (!filteredVehicles.length && selectedVehicle) {
      onSelectVehicle('')
    }
  }, [filteredVehicles, onSelectVehicle, selectedVehicle])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const view = areaViews[area]
    map.flyTo({ center: view.center, zoom: view.zoom, essential: true })
  }, [area])

  useEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(corridorLayerId)) map.setLayoutProperty(corridorLayerId, 'visibility', corridorsVisible ? 'visible' : 'none')
  }, [corridorsVisible])

  const zoom = (amount: number) => {
    const map = mapRef.current
    if (map) map.zoomTo(map.getZoom() + amount, { duration: 250 })
  }
  const resetView = () => {
    const view = areaViews[area]
    mapRef.current?.flyTo({ center: view.center, zoom: view.zoom, essential: true })
  }

  return <div className="lm-map-card">
    <div ref={mapElement} className="lm-map-canvas" role="application" aria-label="Interactive illustrative map of Pune" />
    <div className="lm-map-overlay">
      <span className="lm-map-sample-title">ILLUSTRATIVE SAMPLE DATA</span>
      <span>Not live · Not verified routes</span>
    </div>
    <div className="lm-map-controls" aria-label="Map controls">
      <button type="button" onClick={() => zoom(1)} aria-label="Zoom in"><Plus size={18} /></button>
      <button type="button" onClick={() => zoom(-1)} aria-label="Zoom out"><Minus size={18} /></button>
      <button type="button" onClick={resetView} aria-label="Recenter map"><LocateFixed size={17} /></button>
      <button type="button" onClick={() => setCorridorsVisible(visible => !visible)} aria-pressed={corridorsVisible} aria-label="Toggle sample corridors"><Layers size={17} /></button>
    </div>
    <div className="lm-map-legend">
      <div className="lm-eyebrow">Fleet &amp; Corridor Legend</div>
      <div className="lm-legend-items">
        {vehicleTypes.map(({ name, color }) => <span key={name}><i className={`lm-legend-dot lm-dot-${color}`} />{name}</span>)}
        <span><i className="lm-legend-route" />Sample corridor</span>
      </div>
    </div>
    <span className="lm-map-count">{filteredVehicles.length} sample {filteredVehicles.length === 1 ? 'vehicle' : 'vehicles'}</span>
  </div>
}

const vehicleMarkerClasses: Record<VehicleType, string> = {
  'Shared auto': 'lm-marker-auto',
  'E-rickshaw': 'lm-marker-erickshaw',
  Minibus: 'lm-marker-minibus',
  Shuttle: 'lm-marker-shuttle',
}

const vehicleTypes: { name: VehicleType; color: string }[] = [
  { name: 'Shared auto', color: 'slate' },
  { name: 'E-rickshaw', color: 'teal' },
  { name: 'Minibus', color: 'indigo' },
  { name: 'Shuttle', color: 'violet' },
]
