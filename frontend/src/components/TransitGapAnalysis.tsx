import { useEffect, useMemo, useRef, useState } from 'react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, Popup, setWorkerUrl, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import './TransitGapAnalysis.css'
import { vehicleFilterOptions, vehicleTypeLabel, type VehicleTypeId } from '../data/vehicleTypes'
import { deriveGapCandidates, deriveGapViews, filterGapCandidates, gapAreaLabels, activityCellGeoJson, coverageGeoJson, stopPointGeoJson, syntheticFormalStops, GAP_COVERAGE_THRESHOLD_M, type GapAreaId, type GapView } from '../data/transitGapDemo'
import { MobilityAreaFilter, MobilityVehicleFilter, type MobilityAreaOption, type MobilityVehicleOption } from './MobilityFilters'
import MobilityMapControls from './MobilityMapControls'

setWorkerUrl(workerUrl)
const vehicleOptions: MobilityVehicleOption[] = vehicleFilterOptions
const areaOptions: MobilityAreaOption[] = [
  { value: 'all', label: 'All Pune PMRC' },
  ...Object.entries(gapAreaLabels).map(([value, label]) => ({ value, label })),
]
const layerNames = ['tg-coverage-fill', 'tg-coverage-line', 'tg-formal-stops', 'tg-demand-fill', 'tg-demand-line', 'tg-gap-line', 'tg-selected-line']

function relevantStops(zones: GapView[]) {
  const ids = new Set(zones.map(zone => zone.nearestStop.id))
  return syntheticFormalStops.filter(stop => ids.has(stop.id))
}

export default function TransitGapAnalysis() {
  const [area, setArea] = useState('all')
  const [vehicles, setVehicles] = useState<VehicleTypeId[]>(vehicleOptions.map(({ name }) => name))
  const [priority, setPriority] = useState('all')
  const [selectedId, setSelectedId] = useState('GAP-01')
  const [demandVisible, setDemandVisible] = useState(true)
  const [coverageVisible, setCoverageVisible] = useState(true)
  const [gapsVisible, setGapsVisible] = useState(true)
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState(false)
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)

  const filteredZones = useMemo(() => filterGapCandidates(deriveGapCandidates(vehicles), {
    areaId: area === 'all' ? undefined : area as GapAreaId,
    priority: priority === 'all' ? 'all' : priority[0].toUpperCase() + priority.slice(1) as GapView['priority'],
  }), [area, vehicles, priority])
  const selected = filteredZones.find(zone => zone.id === selectedId) ?? filteredZones[0]
  const gapZones = filteredZones
  const uniqueGapAreas = new Set(gapZones.map(zone => zone.areaId)).size
  const gapEvents = gapZones.reduce((sum, zone) => sum + zone.eventCount, 0)
  const highPriorityCount = gapZones.filter(zone => zone.priority === 'High').length
  const gapCount = gapZones.length
  const coverageDenominator = Math.max(1, filteredZones.length)
  const nearGapCount = filteredZones.filter(zone => zone.nearestDistanceM < 1000).length
  const farGapCount = gapCount - nearGapCount
  const areaSummary = useMemo(() => {
    const sums = new Map<string, { count: number; events: number }>()
    for (const zone of gapZones) {
      const value = sums.get(zone.area) ?? { count: 0, events: 0 }
      value.count += 1; value.events += zone.eventCount; sums.set(zone.area, value)
    }
    return [...sums].map(([name, stats]) => ({ name, ...stats })).sort((a, b) => b.events - a.events)
  }, [gapZones])
  const maxAreaEvents = Math.max(1, ...areaSummary.map(item => item.events))
  const stops = useMemo(() => relevantStops(filteredZones), [filteredZones])
  const thresholdLabel = `${GAP_COVERAGE_THRESHOLD_M} m`

  useEffect(() => {
    if (!mapNode.current) return
    let mounted = true
    const map = new MapLibreMap({ container: mapNode.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [73.8567, 18.5204], zoom: 10.1, attributionControl: false })
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    function onZoneClick(event: MapLayerMouseEvent) {
      const feature = event.features?.[0]
      const id = feature?.properties?.id
      if (typeof id === 'string' && feature?.properties?.status === 'gap' && Number(feature.properties.nearestDistanceM) > GAP_COVERAGE_THRESHOLD_M) setSelectedId(id)
    }
    function onStopClick(event: MapLayerMouseEvent) {
      const id = event.features?.[0]?.properties?.id
      const stop = syntheticFormalStops.find(item => item.id === id)
      if (!stop) return
      popupRef.current?.remove()
      popupRef.current = new Popup({ closeButton: true, offset: 10 }).setLngLat(stop.center).setText(`${stop.name} · illustrative synthetic coverage point; not an official PMPML/Metro stop`).addTo(map)
    }
    const onLoad = () => {
      if (!mounted) return
      map.addSource('tg-demand-source', { type: 'geojson', data: activityCellGeoJson(deriveGapViews(vehicleOptions.map(({ name }) => name))) })
      map.addSource('tg-coverage-source', { type: 'geojson', data: coverageGeoJson(syntheticFormalStops) })
      map.addSource('tg-stops-source', { type: 'geojson', data: stopPointGeoJson(syntheticFormalStops) })
      map.addLayer({ id: 'tg-coverage-fill', type: 'fill', source: 'tg-coverage-source', paint: { 'fill-color': '#008378', 'fill-opacity': 0.08 } })
      map.addLayer({ id: 'tg-coverage-line', type: 'line', source: 'tg-coverage-source', paint: { 'line-color': '#008378', 'line-width': 1.2, 'line-opacity': 0.6, 'line-dasharray': [2, 2] } })
      map.addLayer({ id: 'tg-demand-fill', type: 'fill', source: 'tg-demand-source', paint: { 'fill-color': ['match', ['get', 'status'], 'gap', '#e7a33d', '#008378'], 'fill-opacity': 0.28 } })
      map.addLayer({ id: 'tg-demand-line', type: 'line', source: 'tg-demand-source', paint: { 'line-color': ['match', ['get', 'status'], 'gap', '#c98520', '#00685f'], 'line-width': 1.4, 'line-opacity': 0.75 } })
      map.addLayer({ id: 'tg-gap-line', type: 'line', source: 'tg-demand-source', filter: ['==', ['get', 'status'], 'gap'], paint: { 'line-color': '#c53e37', 'line-width': 2.3, 'line-dasharray': [1.5, 1.5] } })
      map.addLayer({ id: 'tg-selected-line', type: 'line', source: 'tg-demand-source', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#202e43', 'line-width': 3.2 } })
      map.addLayer({ id: 'tg-formal-stops', type: 'circle', source: 'tg-stops-source', paint: { 'circle-radius': 5, 'circle-color': '#4b41e1', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      map.on('click', 'tg-demand-fill', onZoneClick)
      map.on('click', 'tg-gap-line', onZoneClick)
      map.on('click', 'tg-formal-stops', onStopClick)
      for (const layer of ['tg-demand-fill', 'tg-gap-line', 'tg-formal-stops']) {
        map.on('mouseenter', layer, () => { map.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = '' })
      }
      map.resize()
      setMapReady(true)
    }
    const onError = () => { if (mounted && !map.isStyleLoaded()) setMapError(true) }
    map.on('load', onLoad); map.on('error', onError)
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(mapNode.current)
    const frame = requestAnimationFrame(() => map.resize())
    return () => { mounted = false; cancelAnimationFrame(frame); observer.disconnect(); popupRef.current?.remove(); popupRef.current = null; map.off('load', onLoad); map.off('error', onError); map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const demand = map.getSource('tg-demand-source') as GeoJSONSource | undefined
    const visibleGapIds = new Set(filteredZones.map(zone => zone.id))
    const activityZones = deriveGapViews(vehicles).filter(zone =>
      (area === 'all' || zone.areaId === area) && (zone.status === 'covered' || visibleGapIds.has(zone.id))
    )
    demand?.setData(activityCellGeoJson(activityZones))
    const coverage = map.getSource('tg-coverage-source') as GeoJSONSource | undefined
    coverage?.setData(coverageGeoJson(stops))
    const stopSource = map.getSource('tg-stops-source') as GeoJSONSource | undefined
    stopSource?.setData(stopPointGeoJson(stops))
    if (map.getLayer('tg-selected-line')) map.setFilter('tg-selected-line', ['==', ['get', 'id'], selected?.id ?? ''])
    for (const layer of layerNames) if (map.getLayer(layer)) {
      const groupVisible = layer.startsWith('tg-coverage') || layer === 'tg-formal-stops' ? coverageVisible : layer === 'tg-gap-line' || layer === 'tg-selected-line' ? gapsVisible : demandVisible
      map.setLayoutProperty(layer, 'visibility', groupVisible ? 'visible' : 'none')
    }
  }, [area, filteredZones, stops, selected?.id, mapReady, demandVisible, coverageVisible, gapsVisible, vehicles])

  useEffect(() => {
    if (!mapRef.current || !mapReady || !selected) return
    mapRef.current.easeTo({ center: selected.center, duration: 350 })
  }, [selected, mapReady])

  const toggleVehicle = (type: VehicleTypeId) => setVehicles(current => current.includes(type) ? current.filter(item => item !== type) : [...current, type])
  const toggleAllLayers = () => {
    const next = !(demandVisible && coverageVisible && gapsVisible)
    setDemandVisible(next); setCoverageVisible(next); setGapsVisible(next)
  }
  const selectZone = (zone: GapView) => { setSelectedId(zone.id); mapRef.current?.easeTo({ center: zone.center, duration: 350 }) }
  const recenter = () => {
    const map = mapRef.current
    if (!map) return
    if (filteredZones.length) {
      const bounds = filteredZones.reduce((value, zone) => value.extend(zone.center), new LngLatBounds())
      map.fitBounds(bounds, { padding: 70, maxZoom: 11.5, duration: 450 })
    } else map.flyTo({ center: [73.8567, 18.5204], zoom: 10.1, duration: 400 })
  }

  return <div className="transit-gap space-y-4">
    <section className="tg-heading"><div><div className="tg-title-row"><h1>Transit Gap Analysis</h1><span className="tg-badge"><i />Synthetic Demo Data</span></div><p>Compare illustrative dwell-proxy activity cells with illustrative {thresholdLabel} formal-stop coverage buffers. Candidate gaps are synthetic analysis examples, not confirmed underserved areas or verified transit coverage.</p></div></section>
    <section className="tg-toolbar" aria-label="Transit gap filters"><div className="tg-toolbar-left"><MobilityAreaFilter id="tg-area" value={area} options={areaOptions} onChange={setArea} /><MobilityVehicleFilter label="Mode:" options={vehicleOptions} selected={vehicles} onToggle={toggleVehicle} /></div><div className="tg-toolbar-right"><label className="tg-priority">Priority<select value={priority} onChange={event => setPriority(event.target.value)} aria-label="Filter by sample priority"><option value="all">All Priority Levels</option><option value="high">High Priority</option><option value="medium">Medium Priority</option><option value="low">Low Priority</option></select></label><span className="tg-period"><i />Sample Period 7D</span></div></section>
    <section className="tg-kpis" aria-label="Filtered transit gap metrics"><Kpi label="CANDIDATE GAP CELLS" value={gapCount.toLocaleString()} note={`Every candidate exceeds ${thresholdLabel}`} /><Kpi label="SAMPLE AREAS WITH GAPS" value={uniqueGapAreas.toLocaleString()} note="Distinct illustrative area groupings" /><Kpi label="DWELL-PROXY EVENTS IN GAPS" value={gapEvents.toLocaleString()} note="Synthetic activity; not passenger counts" /><Kpi label="HIGH-PRIORITY CANDIDATES" value={highPriorityCount.toLocaleString()} note="Gap cells with highest sample activity" /></section>
    <section className="tg-map-layout">
      <article className="tg-card tg-map-card"><div className="tg-map-heading"><h2>Pune PMRC Transit Coverage &amp; Candidate Gap Areas</h2><span>OpenFreeMap Liberty · {thresholdLabel} threshold</span></div><div className="tg-map-wrap"><div ref={mapNode} className="tg-map" role="application" aria-label="Interactive geographical map showing synthetic activity cells, coverage buffers and candidate transit gaps" />
        <div className="tg-map-hud"><strong>{selected ? `${selected.id} · ${selected.name}` : 'No candidate area selected'}</strong><span>SYNTHETIC ACTIVITY + ILLUSTRATIVE COVERAGE</span></div>
        <div className="tg-layer-toggles" aria-label="Map layer visibility"><label><input type="checkbox" checked={demandVisible} onChange={event => setDemandVisible(event.target.checked)} />Activity cells</label><label><input type="checkbox" checked={coverageVisible} onChange={event => setCoverageVisible(event.target.checked)} />{thresholdLabel} synthetic coverage</label><label><input type="checkbox" checked={gapsVisible} onChange={event => setGapsVisible(event.target.checked)} />Candidate gap outlines</label></div>
        <div className="tg-map-controls"><MobilityMapControls onZoomIn={() => mapRef.current?.zoomTo(mapRef.current.getZoom() + 1, { duration: 250 })} onZoomOut={() => mapRef.current?.zoomTo(mapRef.current.getZoom() - 1, { duration: 250 })} onReset={recenter} onToggle={toggleAllLayers} togglePressed={demandVisible && coverageVisible && gapsVisible} toggleLabel="Toggle all transit analysis map layers" /></div>
        <div className="tg-legend"><strong>Illustrative coverage classification</strong><span><i className="covered" />Activity cell within {thresholdLabel}</span><span><i className="uncovered" />Activity cell beyond {thresholdLabel}</span><span><i className="gap" />Candidate gap outline</span><span><i className="stop" />Synthetic formal-stop proxy and buffer</span></div>
        {mapError && <div className="tg-map-error">Map tiles could not be loaded; check access to OpenFreeMap.</div>}
      </div></article>
      <aside className="tg-card tg-detail" aria-live="polite">{selected ? <><div className="tg-detail-top"><div><span className="tg-eyebrow">TRANSIT GAP DETAILS · SAMPLE</span><h2>{selected.name}</h2><span className="tg-id">{selected.id} · {selected.area}</span></div><span className={`tg-priority-badge ${selected.priority.toLowerCase()}`}>{selected.priority} Priority</span></div><dl className="tg-detail-list"><div><dt>Sample dwell-proxy events</dt><dd>{selected.eventCount.toLocaleString()}</dd></div><div><dt>Nearest illustrative stop</dt><dd>{selected.nearestStop.name}</dd></div><div><dt>Distance to point</dt><dd>{selected.nearestDistanceM.toLocaleString()} m</dd></div><div><dt>Coverage threshold</dt><dd>{GAP_COVERAGE_THRESHOLD_M} m</dd></div><div><dt>Classification</dt><dd>Beyond {GAP_COVERAGE_THRESHOLD_M} m threshold · candidate gap</dd></div><div><dt>Sample modes</dt><dd><span className="tg-mode-list">{selected.vehicleTypes.map(type => <span key={type}>{vehicleTypeLabel(type)}</span>)}</span></dd></div></dl><p className="tg-disclosure">Coverage point and activity values are synthetic. This distance comparison does not verify official transit stop coverage. Dwell-proxy activity does not confirm passenger demand, boardings, or alightings.</p></> : <div className="tg-empty"><strong>No sample areas match</strong>Adjust the geographic area, mode, or priority filters.</div>}</aside>
    </section>
    <section className="tg-analytics">
      <article className="tg-card tg-analytics-card"><span className="tg-eyebrow">CURRENT FILTERED GAP CANDIDATES</span><h2>Coverage Distance Distribution</h2><p className="tg-subtitle">All shown cells exceed {thresholdLabel}; grouped by distance to illustrative stop points</p>{filteredZones.length ? <><div className="tg-distribution"><span className="near-gap" style={{ width: `${nearGapCount / coverageDenominator * 100}%`, backgroundColor: '#d99a32' }}>{nearGapCount ? `${Math.round(nearGapCount / coverageDenominator * 100)}%` : ''}</span><span className="far-gap" style={{ width: `${farGapCount / coverageDenominator * 100}%`, backgroundColor: '#df6257' }}>{farGapCount ? `${Math.round(farGapCount / coverageDenominator * 100)}%` : ''}</span></div><div className="tg-summary"><div><span>&gt;{thresholdLabel} and under 1 km</span><strong>{nearGapCount}</strong></div><div><span>1 km or more from synthetic point</span><strong>{farGapCount}</strong></div></div></> : <Empty />}</article>
      <article className="tg-card tg-analytics-card"><span className="tg-eyebrow">GAP CELLS BY AREA</span><h2>Sample Activity in Candidate Areas</h2><p className="tg-subtitle">Ranked by synthetic dwell-proxy event count · no population estimates</p>{areaSummary.length ? areaSummary.map(item => <div className="tg-area-row" key={item.name}><span>{item.name}</span><span className="tg-bar"><i style={{ width: `${item.events / maxAreaEvents * 100}%` }} /></span><strong>{item.events.toLocaleString()}</strong></div>) : <Empty />}</article>
    </section>
    <section className="tg-card overflow-hidden"><div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-100 px-4 py-3"><div><span className="tg-eyebrow">SYNTHETIC SAMPLE</span><h2 className="mt-1 font-display text-base font-semibold">Ranked Candidate Gap Cells</h2></div><span className="text-[10px] text-slate-500">{gapZones.length} gap cells · {thresholdLabel} illustrative threshold</span></div>{gapZones.length ? <div className="tg-table-wrap"><table className="tg-table"><thead><tr><th>Rank</th><th>Candidate gap area</th><th>Sample area</th><th>Dwell-proxy events</th><th>Vehicle types observed</th><th>Nearest synthetic point</th><th>Distance</th><th>Priority</th></tr></thead><tbody>{gapZones.slice().sort((a, b) => b.eventCount - a.eventCount).map((zone, index) => <tr key={zone.id} aria-selected={selected?.id === zone.id} onClick={() => selectZone(zone)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') selectZone(zone) }} tabIndex={0}><td>#{index + 1}</td><td><span className="tg-id">{zone.id}</span> · {zone.name}</td><td>{zone.area}</td><td>{zone.eventCount.toLocaleString()}</td><td>{zone.vehicleTypes.map(vehicleTypeLabel).join(', ')}</td><td>{zone.nearestStop.name}</td><td>{zone.nearestDistanceM.toLocaleString()} m</td><td><span className={`tg-priority-badge ${zone.priority.toLowerCase()}`}>{zone.priority}</span></td></tr>)}</tbody></table></div> : <Empty />}</section>
    <footer className="tg-provenance"><strong>Data provenance:</strong> No persisted gap-analysis API or formal-stop dataset is available to the frontend. ML `gap_analysis` consumes demand grid coordinates/counts and optional formal-stop `lat`/`lon`; the current pipeline call supplies no formal stops, producing unverified candidate flags with no nearest-stop distances. This screen uses a separate deterministic synthetic fixture. Formal-stop points and buffers are illustrative, activity counts are synthetic dwell-proxy examples, and displayed gaps are not confirmed real-world underserved areas.</footer>
  </div>
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) { return <article className="tg-card tg-kpi"><div className="tg-kpi-label">{label}</div><div className="tg-kpi-value">{value}</div><div className="tg-kpi-note">{note}</div></article> }
function Empty() { return <div className="tg-empty"><strong>No candidate gap cells match</strong>Adjust area, vehicle type, or priority filters.</div> }
