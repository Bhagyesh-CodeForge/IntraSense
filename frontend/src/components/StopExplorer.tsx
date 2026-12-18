import { useEffect, useMemo, useRef, useState } from 'react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, Popup, setWorkerUrl, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Download, Search } from 'lucide-react'
import 'maplibre-gl/dist/maplibre-gl.css'
import './StopExplorer.css'
import { stopExplorerDemo, stopActivity, formatDwell, type StopExplorerCandidate } from '../data/stopExplorerDemo'
import { vehicleFilterOptions, vehicleTypeLabel, type VehicleTypeId } from '../data/vehicleTypes'
import { MobilityAreaFilter, MobilityVehicleFilter, type MobilityAreaOption, type MobilityVehicleOption } from './MobilityFilters'
import MobilityMapControls from './MobilityMapControls'

setWorkerUrl(workerUrl)
const sourceId = 'stop-explorer-candidates'
const areaOptions: MobilityAreaOption[] = [
  { value: 'all', label: 'All Pune PMRC' },
  ...['Swargate', 'Katraj', 'Hinjawadi', 'Wakad', 'Kothrud', 'Deccan', 'Pune Station', 'Hadapsar'].map(area => ({ value: area, label: area })),
]
const vehicleOptions: MobilityVehicleOption[] = vehicleFilterOptions
const activityColors: Record<string, string> = { high: '#dc5b48', moderate: '#e6a33c', limited: '#4d94a0' }

type SortKey = 'events' | 'dwell' | 'name'
type StopFeature = { type: 'Feature'; properties: Record<string, string | number>; geometry: { type: 'Point'; coordinates: [number, number] } }

function toGeoJson(stops: StopExplorerCandidate[], activeVehicles: VehicleTypeId[]) {
  return { type: 'FeatureCollection' as const, features: stops.map(stop => ({
    type: 'Feature' as const,
    properties: { id: stop.id, name: stop.name, area: stop.area, eventCount: stop.eventCount, medianDwellSeconds: stop.medianDwellSeconds, activity: stopActivity(stop), vehicleTypes: stop.vehicleTypes.filter(type => activeVehicles.includes(type)).join(', ') },
    geometry: { type: 'Point' as const, coordinates: stop.coordinates },
  })) }
}

export default function StopExplorer() {
  const [area, setArea] = useState('all')
  const [selectedVehicles, setSelectedVehicles] = useState<VehicleTypeId[]>(vehicleOptions.map(({ name }) => name))
  const [activity, setActivity] = useState('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('events')
  const [selectedId, setSelectedId] = useState('STOP-0001')
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState(false)
  const [stopsVisible, setStopsVisible] = useState(true)
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)

  const filteredStops = useMemo(() => stopExplorerDemo.filter(stop =>
    (area === 'all' || stop.area === area) &&
    stop.vehicleTypes.some(type => selectedVehicles.includes(type)) &&
    (activity === 'all' || stopActivity(stop) === activity) &&
    `${stop.id} ${stop.name} ${stop.area}`.toLowerCase().includes(query.trim().toLowerCase())
  ).sort((a, b) => sort === 'events' ? b.eventCount - a.eventCount : sort === 'dwell' ? b.medianDwellSeconds - a.medianDwellSeconds : a.id.localeCompare(b.id)), [area, selectedVehicles, activity, query, sort])
  const selected = filteredStops.find(stop => stop.id === selectedId) ?? filteredStops[0]
  const totalEvents = filteredStops.reduce((sum, stop) => sum + stop.eventCount, 0)
  const medianDwell = filteredStops.length ? (() => {
    const sorted = filteredStops.map(stop => stop.medianDwellSeconds).sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
  })() : 0
  const highActivity = filteredStops.filter(stop => stopActivity(stop) === 'high').length
  const areaCounts = useMemo(() => Object.entries(filteredStops.reduce<Record<string, number>>((counts, stop) => { counts[stop.area] = (counts[stop.area] ?? 0) + 1; return counts }, {})).sort((a, b) => b[1] - a[1]), [filteredStops])
  const maxAreaCount = Math.max(1, ...areaCounts.map(([, count]) => count))
  const vehicleCounts = useMemo(() => vehicleOptions.map(({ name }) => ({ name, count: filteredStops.filter(stop => stop.vehicleTypes.includes(name)).length })), [filteredStops])

  useEffect(() => {
    if (!mapNode.current) return
    let mounted = true
    const map = new MapLibreMap({ container: mapNode.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [73.8567, 18.5204], zoom: 10.4, attributionControl: false })
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    const onLoad = () => {
      if (!mounted) return
      map.addSource(sourceId, { type: 'geojson', data: toGeoJson(stopExplorerDemo, vehicleOptions.map(({ name }) => name)) })
      map.addLayer({ id: 'stop-explorer-circles', type: 'circle', source: sourceId, paint: {
        'circle-radius': ['match', ['get', 'activity'], 'high', 9, 'moderate', 7, 5],
        'circle-color': ['match', ['get', 'activity'], 'high', activityColors.high, 'moderate', activityColors.moderate, activityColors.limited],
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2, 'circle-opacity': 0.9,
      } })
      map.addLayer({ id: 'stop-explorer-selected', type: 'circle', source: sourceId, filter: ['==', ['get', 'id'], ''], paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#00685f', 'circle-stroke-width': 3 } })
      map.on('click', 'stop-explorer-circles', onStopClick)
      map.on('mouseenter', 'stop-explorer-circles', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'stop-explorer-circles', () => { map.getCanvas().style.cursor = '' })
      map.resize()
      setMapReady(true)
    }
    const onError = () => { if (mounted && !map.isStyleLoaded()) setMapError(true) }
    function onStopClick(event: MapLayerMouseEvent) {
      const feature = event.features?.[0] as StopFeature | undefined
      const id = feature?.properties?.id
      if (typeof id !== 'string') return
      setSelectedId(id)
      const stop = stopExplorerDemo.find(candidate => candidate.id === id)
      if (!stop) return
      popupRef.current?.remove()
      popupRef.current = new Popup({ closeButton: true, offset: 12 }).setLngLat(stop.coordinates).setHTML(`<strong>${stop.name}</strong><br>${stop.id}<br>${stop.eventCount} sample dwell-proxy events<br>Median dwell: ${formatDwell(stop.medianDwellSeconds)}<br><small>Synthetic candidate; not an official stop.</small>`).addTo(map)
    }
    map.on('load', onLoad)
    map.on('error', onError)
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(mapNode.current)
    const frame = requestAnimationFrame(() => map.resize())
    return () => { mounted = false; cancelAnimationFrame(frame); observer.disconnect(); popupRef.current?.remove(); popupRef.current = null; map.off('load', onLoad); map.off('error', onError); map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const source = map.getSource(sourceId) as GeoJSONSource | undefined
    source?.setData(toGeoJson(filteredStops, selectedVehicles))
    if (map.getLayer('stop-explorer-circles')) map.setLayoutProperty('stop-explorer-circles', 'visibility', stopsVisible ? 'visible' : 'none')
    if (map.getLayer('stop-explorer-selected')) {
      map.setLayoutProperty('stop-explorer-selected', 'visibility', stopsVisible ? 'visible' : 'none')
      map.setFilter('stop-explorer-selected', ['==', ['get', 'id'], selected?.id ?? ''])
    }
  }, [filteredStops, selected?.id, mapReady, stopsVisible, selectedVehicles])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !selected) return
    map.easeTo({ center: selected.coordinates, duration: 350, ...(map.getZoom() < 11 ? { zoom: 11 } : {}) })
  }, [selected, mapReady])

  const exportGeoJson = () => {
    const output = { ...toGeoJson(filteredStops, selectedVehicles), properties: { dataset: 'synthetic illustrative stop candidates', validated: false, semantics: 'event_count represents total dwell-proxy stop events per candidate cluster, not vehicle-filtered passenger boardings or alightings' } }
    const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/geo+json' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'intrasense-sample-stop-candidates.geojson'; anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const toggleVehicle = (type: VehicleTypeId) => setSelectedVehicles(current => current.includes(type) ? current.filter(value => value !== type) : [...current, type])
  const sortRows = (key: SortKey) => setSort(current => current === key && key === 'events' ? 'name' : key)

  return <div className="stop-explorer space-y-4">
    <section className="se-heading"><div><div className="se-title-row"><h1>Stop Explorer</h1><span className="se-badge"><i />Synthetic Demo Data</span></div><p>Explore synthetic stop-candidate clusters derived from dwell-event patterns. These are illustrative candidates, not verified official transit stops; dwell events do not confirm passenger boarding or alighting.</p></div><button className="se-button" type="button" onClick={exportGeoJson}><Download size={15} />Export GeoJSON</button></section>
    <section className="se-toolbar" aria-label="Stop filters">
      <label className="se-search"><Search size={15} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search stop name, ID, or locality..." aria-label="Search stop name, ID, or locality" /></label>
      <MobilityAreaFilter id="se-area" value={area} options={areaOptions} onChange={setArea} />
      <div className="se-vehicle-filter-wrap"><MobilityVehicleFilter options={vehicleOptions} selected={selectedVehicles} onToggle={toggleVehicle} /><span className="se-filter-count">{selectedVehicles.length} of {vehicleOptions.length} included</span></div>
      <label className="se-filter-activity"><span>Sample activity</span><select value={activity} onChange={event => setActivity(event.target.value)} aria-label="Filter by sample stop-event activity"><option value="all">All levels</option><option value="high">High</option><option value="moderate">Moderate</option><option value="limited">Limited</option></select></label>
      <label className="se-filter-activity"><span>Sort</span><select value={sort} onChange={event => setSort(event.target.value as SortKey)} aria-label="Sort stop candidates"><option value="events">Sample events</option><option value="dwell">Median dwell</option><option value="name">Stop ID</option></select></label>
    </section>
    <section className="se-kpis" aria-label="Filtered sample stop metrics">
      <Kpi label="CANDIDATE STOP CLUSTERS" value={filteredStops.length.toLocaleString()} note="Synthetic, unvalidated candidates" />
      <Kpi label="DWELL-PROXY STOP EVENTS" value={totalEvents.toLocaleString()} note="Not passenger boardings or alightings" />
      <Kpi label="MEDIAN DWELL DURATION" value={filteredStops.length ? formatDwell(medianDwell) : '—'} note="Median of candidate cluster medians" />
      <Kpi label="HIGH SAMPLE ACTIVITY" value={highActivity.toLocaleString()} note="Candidates with 120+ sample events" />
    </section>
    <section className="se-main-grid">
      <div className="se-card se-map-card"><div ref={mapNode} className="se-map" role="application" aria-label="Interactive geographical map of synthetic Pune stop candidates" />
        {mapError && <div className="se-map-hud"><strong>Map tiles could not be loaded.</strong><span>Check network access to OpenFreeMap.</span></div>}
        <div className="se-map-hud"><strong>{selected ? `${selected.id} · ${selected.name}` : 'No candidate selected'}</strong><span>SYNTHETIC CANDIDATE LOCATIONS · NOT OFFICIAL STOPS</span></div>
        <div className="se-map-legend"><strong>Sample dwell-event activity</strong><span><i className="high" />High</span><span><i className="moderate" />Moderate</span><span><i className="limited" />Limited</span></div>
        <div className="se-map-controls"><MobilityMapControls onZoomIn={() => mapRef.current?.zoomTo((mapRef.current.getZoom() ?? 10) + 1, { duration: 250 })} onZoomOut={() => mapRef.current?.zoomTo((mapRef.current.getZoom() ?? 10) - 1, { duration: 250 })} onReset={() => { if (filteredStops.length) { const bounds = filteredStops.reduce((value, stop) => value.extend(stop.coordinates), new LngLatBounds()); mapRef.current?.fitBounds(bounds, { padding: 70, maxZoom: 12, duration: 450 }) } else mapRef.current?.flyTo({ center: [73.8567, 18.5204], zoom: 10.4, duration: 400 }) }} onToggle={() => setStopsVisible(value => !value)} togglePressed={stopsVisible} toggleLabel="Toggle candidate stop markers" /></div>
      </div>
      <aside className="se-card se-detail" aria-live="polite">{selected ? <><div><span className="se-eyebrow">SELECTED CANDIDATE</span><h2>{selected.name}</h2><span className="se-id">{selected.id}</span></div><span className="se-status">Candidate · Not an official stop</span><div className="se-detail-grid"><Metric label="Illustrative area" value={selected.area} /><Metric label="Sample dwell events" value={selected.eventCount.toLocaleString()} /><Metric label="Median dwell" value={formatDwell(selected.medianDwellSeconds)} /><Metric label="Activity band" value={`${stopActivity(selected)} sample activity`} /></div><div><span className="se-eyebrow">VEHICLE TYPES MATCHING FILTER</span><div className="se-vehicle-tags">{selected.vehicleTypes.filter(type => selectedVehicles.includes(type)).map(type => <span key={type}>{vehicleTypeLabel(type)}</span>)}</div></div><p className="se-detail-note">Event counts represent total synthetic dwell-proxy events for this candidate cluster; the ML output does not provide vehicle-specific event counts. Dwell activity does not establish passenger boarding, alighting, or an official transit stop.</p></> : <div className="se-empty"><strong>No stop selected</strong>Adjust filters to see candidate details.</div>}</aside>
    </section>
    <section className="se-analysis-grid" aria-label="Filtered candidate summaries">
      <article className="se-card se-analysis-card"><span className="se-eyebrow">TOP ACTIVITY</span><h2>Highest Sample Event Clusters</h2><p className="se-subtitle">Ranked by synthetic dwell-proxy event count</p>{filteredStops.length ? filteredStops.slice(0, 5).map(stop => <button key={stop.id} type="button" className="se-rank-row w-full border-0 bg-transparent p-0 text-left cursor-pointer" onClick={() => setSelectedId(stop.id)}><span>{stop.name}</span><span className="se-bar"><i style={{ width: `${100 * stop.eventCount / Math.max(...filteredStops.map(item => item.eventCount))}%` }} /></span><strong>{stop.eventCount}</strong></button>) : <Empty />}</article>
      <article className="se-card se-analysis-card"><span className="se-eyebrow">SAMPLE AREA GROUPING</span><h2>Candidate Clusters by Area</h2><p className="se-subtitle">Illustrative labels; not official zone boundaries</p>{areaCounts.length ? areaCounts.map(([name, count]) => <div className="se-rank-row" key={name}><span>{name}</span><span className="se-bar"><i style={{ width: `${100 * count / maxAreaCount}%` }} /></span><strong>{count}</strong></div>) : <Empty />}</article>
      <article className="se-card se-analysis-card"><span className="se-eyebrow">OBSERVED IN SAMPLE</span><h2>Vehicle Types at Candidate Stops</h2><p className="se-subtitle">Candidate cluster associations; categories may overlap</p>{vehicleCounts.filter(item => selectedVehicles.includes(item.name)).map(item => <div className="se-type-row" key={item.name}><span>{vehicleTypeLabel(item.name)}</span><strong>{item.count} clusters</strong></div>)}{!selectedVehicles.length && <Empty />}</article>
    </section>
    <section className="se-card overflow-hidden"><div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-100 px-4 py-3"><div><span className="se-eyebrow">SYNTHETIC DIRECTORY</span><h2 className="mt-1 font-display text-base font-semibold">Candidate Stop Clusters</h2></div><span className="text-[10px] text-slate-500">{filteredStops.length} shown · sorted by {sort === 'events' ? 'sample events' : sort === 'dwell' ? 'median dwell' : 'stop ID'}</span></div>
      {filteredStops.length ? <div className="se-table-wrap"><table className="se-table"><thead><tr><th><button type="button" onClick={() => sortRows('name')}>Candidate ID ↕</button></th><th>Stop / locality</th><th>Sample area</th><th><button type="button" onClick={() => sortRows('events')}>Dwell events ↕</button></th><th><button type="button" onClick={() => sortRows('dwell')}>Median dwell ↕</button></th><th>Vehicle types matching filter</th><th>Activity</th></tr></thead><tbody>{filteredStops.map(stop => <tr key={stop.id} aria-selected={selected?.id === stop.id} onClick={() => setSelectedId(stop.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') setSelectedId(stop.id) }} tabIndex={0}><td className="se-id">{stop.id}</td><td>{stop.name}</td><td>{stop.area}</td><td className="se-count">{stop.eventCount}</td><td>{formatDwell(stop.medianDwellSeconds)}</td><td>{stop.vehicleTypes.filter(type => selectedVehicles.includes(type)).map(vehicleTypeLabel).join(' / ')}</td><td><span className="capitalize">{stopActivity(stop)}</span></td></tr>)}</tbody></table></div> : <Empty />}
    </section>
    <div className="se-disclosure"><strong>Data provenance:</strong> Synthetic demo fixture shaped to the ML stop-candidate output (`stop_candidate_id`, coordinates, event count and median dwell duration). Candidate locations and counts are illustrative, not persisted observations or validated stops. Dwell events are not confirmed passenger boardings or alightings.</div>
  </div>
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) { return <article className="se-card se-kpi"><div className="se-kpi-label">{label}</div><div className="se-kpi-value">{value}</div><div className="se-kpi-note">{note}</div></article> }
function Metric({ label, value }: { label: string; value: string }) { return <div className="se-detail-metric"><span>{label}</span><strong>{value}</strong></div> }
function Empty() { return <div className="se-empty"><strong>No sample candidates match</strong>Adjust area, vehicle type, activity or search filters.</div> }
