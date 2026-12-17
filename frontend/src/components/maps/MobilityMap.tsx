import { useEffect, useRef, useState } from 'react'
import { Layers2, LocateFixed, Truck } from 'lucide-react'
import { AttributionControl, Map as MapLibreMap, NavigationControl, Popup, setWorkerUrl, type ExpressionSpecification, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { illustrativeCorridors } from '../../data/maps/illustrativeCorridors'
import { illustrativeVehicles } from '../../data/maps/illustrativeVehicles'
import { isVehicleTypeId, vehicleTypeById, vehicleTypeLabel, vehicleTypeConfig } from '../../data/vehicleTypes'

// Configure the v6 worker once when this module loads, before any map is created.
setWorkerUrl(workerUrl)

const corridorSourceId = 'illustrative-corridors'
const corridorLayerId = 'illustrative-corridor-lines'
const vehicleSourceId = 'illustrative-vehicles'
const vehicleLayerId = 'illustrative-vehicle-points'
const vehicleColorExpression = ['match', ['get', 'vehicleType'], ...vehicleTypeConfig.flatMap(({ id }) => [id, vehicleTypeById[id].color]), '#64748b'] as unknown as ExpressionSpecification
export default function MobilityMap() {
  const mapElement = useRef<HTMLDivElement>(null)
  const mapFrame = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const [corridorsVisible, setCorridorsVisible] = useState(true)
  const [vehiclesVisible, setVehiclesVisible] = useState(true)
  const corridorsVisibleRef = useRef(corridorsVisible)
  const vehiclesVisibleRef = useRef(vehiclesVisible)

  useEffect(() => {
    corridorsVisibleRef.current = corridorsVisible
    vehiclesVisibleRef.current = vehiclesVisible
  }, [corridorsVisible, vehiclesVisible])

  useEffect(() => {
    if (!mapElement.current) return

    const map = new MapLibreMap({
      container: mapElement.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [73.8567, 18.5204],
      zoom: 11.5,
      attributionControl: false,
    })
    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: true }), 'top-right')
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')

    const handleError = (event: { error: unknown }) => {
      console.error('[INTRASENSE map] error event', event.error ?? event)
    }
    const handleContextLost = (event: Event) => {
      event.preventDefault()
      console.error('[INTRASENSE map] WebGL context lost')
    }
    const handleContextRestored = () => {
      console.info('[INTRASENSE map] WebGL context restored')
    }
    map.on('error', handleError)
    map.getCanvas().addEventListener('webglcontextlost', handleContextLost)
    map.getCanvas().addEventListener('webglcontextrestored', handleContextRestored)

    const handleVehicleClick = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]
      if (!feature?.geometry || feature.geometry.type !== 'Point') return
      const coordinates = feature.geometry.coordinates as [number, number]
      const properties = feature.properties ?? {}
      const identifier = typeof properties.identifier === 'string' ? properties.identifier : 'Sample vehicle'
      const vehicleType = typeof properties.vehicleType === 'string' && isVehicleTypeId(properties.vehicleType) ? vehicleTypeLabel(properties.vehicleType) : 'Illustrative vehicle'
      popupRef.current?.remove()
      const content = document.createElement('div')
      content.style.font = '13px/1.5 system-ui, sans-serif'
      const type = document.createElement('strong')
      type.textContent = vehicleType
      const details = document.createElement('span')
      details.textContent = `${identifier} - Illustrative sample`
      content.append(type, document.createElement('br'), details)
      popupRef.current = new Popup({ offset: 12, closeButton: true })
        .setLngLat(coordinates)
        .setDOMContent(content)
        .addTo(map)
    }

    map.on('load', () => {
      if (!map.getSource(corridorSourceId)) map.addSource(corridorSourceId, { type: 'geojson', data: illustrativeCorridors })
      if (!map.getLayer(corridorLayerId)) map.addLayer({
        id: corridorLayerId,
        type: 'line',
        source: corridorSourceId,
        layout: { visibility: corridorsVisibleRef.current ? 'visible' : 'none' },
        paint: { 'line-color': '#26b5a3', 'line-width': 4, 'line-opacity': 0.88 },
      })
      if (!map.getSource(vehicleSourceId)) map.addSource(vehicleSourceId, { type: 'geojson', data: illustrativeVehicles })
      if (!map.getLayer(vehicleLayerId)) map.addLayer({
        id: vehicleLayerId,
        type: 'circle',
        source: vehicleSourceId,
        layout: { visibility: vehiclesVisibleRef.current ? 'visible' : 'none' },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 5, 15, 8],
          'circle-color': vehicleColorExpression,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      })
      map.on('click', vehicleLayerId, handleVehicleClick)
      map.on('mouseenter', vehicleLayerId, () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', vehicleLayerId, () => { map.getCanvas().style.cursor = '' })
    })

    const resizeMap = () => {
      map.resize()
    }
    const observer = new ResizeObserver(resizeMap)
    observer.observe(mapFrame.current ?? mapElement.current)
    const initialResize = window.requestAnimationFrame(() => resizeMap())
    map.once('style.load', resizeMap)

    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(initialResize)
      map.getCanvas().removeEventListener('webglcontextlost', handleContextLost)
      map.getCanvas().removeEventListener('webglcontextrestored', handleContextRestored)
      popupRef.current?.remove()
      popupRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    corridorsVisibleRef.current = corridorsVisible
    const map = mapRef.current
    if (map?.getLayer(corridorLayerId)) {
      map.setLayoutProperty(corridorLayerId, 'visibility', corridorsVisible ? 'visible' : 'none')
    }
  }, [corridorsVisible])

  useEffect(() => {
    vehiclesVisibleRef.current = vehiclesVisible
    const map = mapRef.current
    if (map?.getLayer(vehicleLayerId)) {
      map.setLayoutProperty(vehicleLayerId, 'visibility', vehiclesVisible ? 'visible' : 'none')
    }
  }, [vehiclesVisible])

  function resetView() {
    mapRef.current?.flyTo({ center: [73.8567, 18.5204], zoom: 11.5, essential: true })
  }

  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div><div className="font-display text-base font-semibold text-slate-900">Pune Mobility Network</div><div className="mt-0.5 text-xs text-slate-500">Illustrative map data � Synthetic demonstration coordinates</div></div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={corridorsVisible} onClick={() => setCorridorsVisible(value => !value)} className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[10px] font-semibold transition ${corridorsVisible ? 'border-teal-200 bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-500'}`}><Layers2 size={14}/>Corridors</button>
        <button type="button" aria-pressed={vehiclesVisible} onClick={() => setVehiclesVisible(value => !value)} className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[10px] font-semibold transition ${vehiclesVisible ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-white text-slate-500'}`}><Truck size={14}/>Vehicles</button>
        <button type="button" onClick={resetView} className="grid size-8 place-items-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50" aria-label="Reset map view"><LocateFixed size={15}/></button>
      </div>
    </div>
    <div ref={mapFrame} className="relative h-[360px] w-full bg-slate-900 sm:h-[480px] lg:h-[580px]">
      <div ref={mapElement} className="absolute inset-0" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-label="Interactive illustrative mobility map of Pune" role="application" />
      <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-md border border-white/10 bg-slate-950/80 px-3 py-2 text-[10px] text-slate-100 shadow-lg sm:left-4 sm:top-4"><span className="font-semibold">DEMONSTRATION DATA</span><span className="ml-2 text-slate-300">Not live � Not verified routes</span></div>
    </div>
  </section>
}
