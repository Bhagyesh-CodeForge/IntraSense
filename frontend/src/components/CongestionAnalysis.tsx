import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, Popup, setWorkerUrl, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection, LineString } from 'geojson'
import { Activity, AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Gauge, Info, TrendingDown } from 'lucide-react'
import { MobilityAreaFilter, MobilityVehicleFilter } from './MobilityFilters'
import MobilityMapControls from './MobilityMapControls'
import { classifyCongestion, congestionAreas, congestionGeoJson, congestionVehicles, deriveCongestionView, type CongestionPeriod, type CongestionSegmentView, type CongestionTime, type CongestionVehicle } from '../data/congestionDemo'
import { vehicleTypeById, vehicleTypeLabel } from '../data/vehicleTypes'
import './CongestionAnalysis.css'
import 'maplibre-gl/dist/maplibre-gl.css'

setWorkerUrl(workerUrl)

const sourceId = 'congestion-road-segments'
const lineLayerId = 'congestion-road-segments-lines'
const selectedLayerId = 'congestion-road-segments-selected'
const center: [number, number] = [73.8567, 18.5204]
type SortKey = 'name' | 'area' | 'meanSpeedKmh' | 'freeFlowSpeedKmh' | 'speedRatio' | 'congestionLevel'

export default function CongestionAnalysis() {
  const [area, setArea] = useState<'all' | CongestionSegmentView['area']>('all')
  const [vehicleTypes, setVehicleTypes] = useState<CongestionVehicle[]>(congestionVehicles.map(({ name }) => name))
  const [period, setPeriod] = useState<CongestionPeriod>('7d')
  const [time, setTime] = useState<CongestionTime>('all')
  const [selectedId, setSelectedId] = useState('SEG-04')
  const [segmentsVisible, setSegmentsVisible] = useState(true)
  const [mapStatus, setMapStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [mapError, setMapError] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; direction: 'asc' | 'desc' }>({ key: 'speedRatio', direction: 'asc' })
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const timeLabelRef = useRef(timeLabel(time))
  const visibilityRef = useRef(segmentsVisible)
  const selectedIdRef = useRef(selectedId)
  const featureDataRef = useRef<FeatureCollection<LineString, { id: string; name: string; area: string; speed: number; freeFlow: number; speedRatio: number; level: ReturnType<typeof classifyCongestion>; sampleCount: number }>>({ type: 'FeatureCollection', features: [] })

  const view = useMemo(() => deriveCongestionView({ area, vehicleTypes, period, time }), [area, vehicleTypes, period, time])
  const geoJson = useMemo(() => congestionGeoJson(view.segments), [view.segments])
  const selected = view.segments.find(segment => segment.id === selectedId) ?? view.mostCongested
  const sortedSegments = useMemo(() => [...view.segments].sort((a, b) => {
    const left = a[sort.key]
    const right = b[sort.key]
    const comparison = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right))
    return sort.direction === 'asc' ? comparison : -comparison
  }), [view.segments, sort])
  const averageFreeFlow = view.observations.length ? view.observations.reduce((sum, sample) => sum + sample.freeFlowSpeedKmh, 0) / view.observations.length : null

  useEffect(() => { timeLabelRef.current = timeLabel(time) }, [time])

  const selectSegment = useCallback((id: string) => {
    popupRef.current?.remove()
    popupRef.current = null
    setSelectedId(id)
    const segment = view.segments.find(item => item.id === id)
    if (segment && mapRef.current) {
      const bounds = segment.coordinates.reduce((accumulator, point) => accumulator.extend(point), new LngLatBounds())
      mapRef.current.fitBounds(bounds, { padding: 80, maxZoom: 14, duration: 450 })
    }
  }, [view.segments])
  const segmentsRef = useRef(view.segments)
  const selectSegmentRef = useRef(selectSegment)

  useEffect(() => {
    segmentsRef.current = view.segments
    selectSegmentRef.current = selectSegment
  }, [view.segments, selectSegment])

  useEffect(() => {
    featureDataRef.current = geoJson
    popupRef.current?.remove()
    popupRef.current = null
    const source = mapRef.current?.getSource(sourceId)
    if (source?.type === 'geojson') (source as GeoJSONSource).setData(geoJson)
  }, [geoJson])

  useEffect(() => {
    visibilityRef.current = segmentsVisible
    const map = mapRef.current
    for (const id of [lineLayerId, selectedLayerId]) {
      if (map?.getLayer(id)) map.setLayoutProperty(id, 'visibility', segmentsVisible ? 'visible' : 'none')
    }
  }, [segmentsVisible])

  useEffect(() => {
    selectedIdRef.current = selected?.id ?? ''
    const map = mapRef.current
    if (map?.getLayer(selectedLayerId)) map.setFilter(selectedLayerId, ['==', ['get', 'id'], selectedIdRef.current])
  }, [selected])

  useEffect(() => {
    const container = mapNode.current
    if (!container) return
    setMapStatus('loading')
    setMapError('')
    const map = new MapLibreMap({ container, style: 'https://tiles.openfreemap.org/styles/liberty', center, zoom: 10.8, attributionControl: false })
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    const handleError = (event: { error?: unknown }) => {
      const error = event.error
      const message = error instanceof Error ? error.message : String(error ?? 'Unknown map tile or style error')
      setMapError(message)
      setMapStatus('error')
    }
    const handleSegmentClick = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]
      const id = feature?.properties?.id
      if (typeof id !== 'string') return
      selectSegmentRef.current(id)
      const segment = segmentsRef.current.find(item => item.id === id)
      if (!segment) return
      popupRef.current?.remove()
      const popup = document.createElement('div')
      popup.className = 'ca-popup'
      const heading = document.createElement('strong')
      heading.textContent = segment.name
      const details = document.createElement('span')
      details.textContent = `${segment.meanSpeedKmh.toFixed(1)} km/h · ${(segment.speedRatio * 100).toFixed(0)}% of free-flow · ${segment.congestionLevel} · ${segment.vehicleTypes.map(vehicleTypeLabel).join(', ')} · ${timeLabelRef.current} · synthetic sample`
      popup.append(heading, details)
      popupRef.current = new Popup({ closeButton: true, closeOnClick: false, offset: 10 }).setLngLat(event.lngLat).setDOMContent(popup).addTo(map)
    }
    const handleLoad = () => {
      map.addSource(sourceId, { type: 'geojson', data: featureDataRef.current })
      map.addLayer({ id: lineLayerId, type: 'line', source: sourceId, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: visibilityRef.current ? 'visible' : 'none' }, paint: { 'line-color': ['match', ['get', 'level'], 'severe', '#dc3f45', 'high', '#ea6650', 'moderate', '#e59b31', '#14946d'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 4, 14, 8], 'line-opacity': .83 } })
      map.addLayer({ id: selectedLayerId, type: 'line', source: sourceId, filter: ['==', ['get', 'id'], selectedIdRef.current], layout: { 'line-cap': 'round', 'line-join': 'round', visibility: visibilityRef.current ? 'visible' : 'none' }, paint: { 'line-color': '#173d67', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 7, 14, 12], 'line-opacity': .95 } })
      map.on('click', lineLayerId, handleSegmentClick)
      map.on('mouseenter', lineLayerId, () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', lineLayerId, () => { map.getCanvas().style.cursor = '' })
      setMapStatus('ready')
      setMapError('')
      map.resize()
    }
    map.on('error', handleError)
    map.on('load', handleLoad)
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(container)
    const resizeFrame = window.requestAnimationFrame(() => map.resize())
    return () => {
      window.cancelAnimationFrame(resizeFrame)
      observer.disconnect()
      map.off('error', handleError)
      map.off('load', handleLoad)
      map.off('click', lineLayerId, handleSegmentClick)
      popupRef.current?.remove()
      popupRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [])

  const recenter = () => {
    if (selected) {
      const bounds = selected.coordinates.reduce((accumulator, point) => accumulator.extend(point), new LngLatBounds())
      mapRef.current?.fitBounds(bounds, { padding: 70, maxZoom: 13, duration: 400 })
    } else mapRef.current?.flyTo({ center, zoom: 10.8, duration: 400 })
  }
  const changeSort = (key: SortKey) => setSort(current => current.key === key ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: key === 'speedRatio' ? 'asc' : 'asc' })

  return <div className="congestion-analysis">
    <section className="ca-heading">
      <div><div className="ca-title-row"><h1>Congestion Analysis</h1><span className="ca-badge"><i/>SYNTHETIC DEMO DATA</span></div><p>Identify congestion hotspots and analyse road-segment speed patterns across Pune's informal transit network.</p><small>Congestion is estimated from sample vehicle speeds relative to free-flow speed.</small></div>
    </section>

    <section className="ca-filters" aria-label="Congestion analysis filters">
      <MobilityAreaFilter id="ca-area" value={area} options={congestionAreas.map(option => ({ ...option }))} onChange={value => setArea(value as 'all' | CongestionSegmentView['area'])}/>
      <MobilityVehicleFilter options={congestionVehicles} selected={vehicleTypes} onToggle={vehicle => setVehicleTypes(current => current.includes(vehicle) ? current.filter(item => item !== vehicle) : [...current, vehicle])}/>
      <label className="ca-filter-select"><span>Sample period</span><select value={period} onChange={event => setPeriod(event.target.value as CongestionPeriod)}><option value="7d">Sample Period 7D</option><option value="14d">Sample Period 14D</option><option value="30d">Sample Period 30D</option></select></label>
      <label className="ca-filter-select"><span>Time of day (IST)</span><select value={time} onChange={event => setTime(event.target.value as CongestionTime)}><option value="all">All Day (06:00–22:00 IST)</option><option value="morning">Morning Peak 08:00–11:00 IST</option><option value="evening">Evening Peak 17:00–20:00 IST</option></select></label>
    </section>

    <section className="ca-kpis" aria-label="Filtered congestion indicators">
      <Kpi icon={Activity} label="Congested Road Segments" value={`${view.congestedCount} / ${view.segments.length}`} detail="Sample segments below 80% free-flow speed"/>
      <Kpi icon={AlertTriangle} label="Severe Congestion Hotspots" value={String(view.severeCount)} detail="Speed ratio below 0.30× free-flow" tone="red"/>
      <Kpi icon={Gauge} label="Average Observed Speed" value={view.averageSpeed === null ? '—' : `${view.averageSpeed.toFixed(1)} km/h`} detail={`${view.observations.length.toLocaleString()} synthetic hourly samples`}/>
      <Kpi icon={TrendingDown} label="Average Speed Ratio" value={view.averageRatio === null ? '—' : `${view.averageRatio.toFixed(2)}×`} detail="Observed speed ÷ free-flow speed"/>
    </section>

    <section className="ca-map-insights" aria-label="Congestion map and insights">
      <article className="ca-card ca-map-panel"><div className="ca-card-heading"><div><h2>Pune Road Congestion Map</h2><p>Sample segment speeds · {period.toUpperCase()} · {timeLabel(time)}</p></div><span className="ca-sample-tag">Illustrative segments</span></div>
        <div className="ca-map-frame"><div ref={mapNode} className="ca-map" role="application" aria-label="Interactive MapLibre map of Pune with synthetic congestion road segments"/>
          <div className="ca-map-hud"><span>{selected ? selected.id : 'NO SEGMENT SELECTED'}</span><strong>{selected?.name ?? 'No segments match these filters'}</strong>{selected && <><small>{selected.meanSpeedKmh.toFixed(1)} km/h · {selected.congestionLevel.toUpperCase()} · {selected.vehicleTypes.map(vehicleTypeLabel).join(' / ')}</small><small>{timeLabel(time)} · {period.toUpperCase()} SAMPLE</small></>}</div>
          <MobilityMapControls onZoomIn={() => mapRef.current?.zoomIn({ duration: 250 })} onZoomOut={() => mapRef.current?.zoomOut({ duration: 250 })} onReset={recenter} onToggle={() => setSegmentsVisible(visible => !visible)} togglePressed={segmentsVisible} toggleLabel="Toggle congestion segment layer"/>
          {mapStatus !== 'ready' && <div className={`ca-map-state ${mapStatus === 'error' ? 'error' : ''}`} role={mapStatus === 'error' ? 'alert' : 'status'}>{mapStatus === 'error' ? `Geographical map unavailable: ${mapError || 'map tiles could not be loaded'}` : 'Loading geographical map tiles…'}</div>}
          <div className="ca-map-legend"><span>Congestion level · speed ratio</span><i className="low"/>Low ≥0.80<i className="moderate"/>Moderate 0.50–0.79<i className="high"/>High 0.30–0.49<i className="severe"/>Severe &lt;0.30</div>
          <span className="ca-map-disclosure">Synthetic road geometries and speeds · not measured traffic · © OpenFreeMap</span>
        </div>
      </article>
      <aside className="ca-card ca-insights"><div className="ca-card-heading"><div><span className="ca-kicker">FILTERED SAMPLE ANALYSIS</span><h2>Congestion Hotspot Insights</h2></div><Activity size={18}/></div>
        {view.mostCongested ? <>
          <Insight label="Most Congested Segment" value={view.mostCongested.name} detail={`${view.mostCongested.meanSpeedKmh.toFixed(1)} km/h average observed speed`}/>
          <Insight label="Lowest Speed Ratio" value={`${view.mostCongested.speedRatio.toFixed(2)}× free-flow`} detail={`${view.mostCongested.congestionLevel} · ${view.mostCongested.area}`}/>
          <Insight label="Highest Congestion Area" value={highestCongestionArea(view.segments)} detail="Lowest mean speed ratio among represented areas"/>
          <Insight label="Peak Slowdown Window" value={peakSlowdown(view.hourly)} detail="Lowest hourly average speed relative to free-flow"/>
        </> : <div className="ca-empty">No segments match the current area and vehicle filters. Select at least one vehicle type or another area.</div>}
        <div className="ca-insight-disclaimer"><Info size={14}/>Synthetic demonstration data. Not a live traffic feed.</div>
      </aside>
    </section>

    <section className="ca-analysis-grid" aria-label="Congestion analytics">
      <article className="ca-card ca-chart-card"><div className="ca-card-heading"><div><h2>Hourly Congestion Analysis (06:00–22:00 IST)</h2><p>Sample observed corridor speed vs. free-flow reference · km/h · times in IST</p></div></div><HourlyChart hourly={view.hourly} freeFlow={averageFreeFlow}/></article>
      <article className="ca-card ca-ratio-card"><div className="ca-card-heading"><div><h2>Average Speed Ratio by Vehicle Type</h2><p>Observed speed ÷ corridor free-flow</p></div></div>
        <div className="ca-ratios">{view.vehicleRatios.map(({ vehicleType, speedRatio }) => <div className="ca-ratio-row" key={vehicleType}><div><span>{vehicleTypeLabel(vehicleType)}</span><strong>{speedRatio === null ? '—' : `${speedRatio.toFixed(2)}×`}</strong></div><div className="ca-ratio-track"><i style={{ width: `${Math.max(0, Math.min(100, (speedRatio ?? 0) * 100))}%`, backgroundColor: vehicleTypeById[vehicleType].color }}/></div></div>)}</div>
        <p className="ca-ratio-note">{view.vehicleRatios.find(item => item.speedRatio !== null)?.vehicleType ? vehicleTypeLabel(view.vehicleRatios.find(item => item.speedRatio !== null)!.vehicleType) : 'No vehicle types selected'} values are derived from filtered sample observations.</p>
      </article>
    </section>

    <section className="ca-card ca-table-panel"><div className="ca-table-heading"><div><h2>Ranked Congestion Hotspots</h2><p>Road segments sorted by speed ratio · select a row to inspect it on the map</p></div><span>{sortedSegments.length} sample segments</span></div>
      <div className="ca-table-scroll"><table><thead><tr><th>Rank</th><th><SortButton label="Road Segment" sortKey="name" sort={sort} onClick={changeSort}/></th><th><SortButton label="Area" sortKey="area" sort={sort} onClick={changeSort}/></th><th><SortButton label="Average Speed" sortKey="meanSpeedKmh" sort={sort} onClick={changeSort}/></th><th><SortButton label="Free-Flow Speed" sortKey="freeFlowSpeedKmh" sort={sort} onClick={changeSort}/></th><th><SortButton label="Speed Ratio" sortKey="speedRatio" sort={sort} onClick={changeSort}/></th><th><SortButton label="Congestion Level" sortKey="congestionLevel" sort={sort} onClick={changeSort}/></th></tr></thead><tbody>{sortedSegments.map((segment, index) => <tr key={segment.id} className={selected?.id === segment.id ? 'selected' : ''}><td className="ca-rank">{String(index + 1).padStart(2, '0')}</td><td><button className="ca-segment-button" onClick={() => selectSegment(segment.id)}>{segment.name}</button><small>{segment.id}</small></td><td>{segment.area}</td><td>{segment.meanSpeedKmh.toFixed(1)} km/h</td><td>{segment.freeFlowSpeedKmh.toFixed(1)} km/h</td><td className={`ca-ratio-value ${segment.congestionLevel}`}>{segment.speedRatio.toFixed(2)}×</td><td><span className={`ca-level ${segment.congestionLevel}`}>{levelLabel(segment.congestionLevel)}</span></td></tr>)}</tbody></table>{!sortedSegments.length && <div className="ca-empty">No sample road segments match the selected filters.</div>}</div>
    </section>

    <footer className="ca-provenance"><Info size={16}/><p><strong>Data Provenance:</strong> All displayed speeds, segment geometries and congestion classifications are deterministic synthetic demonstration data. These values are not validated real-world traffic measurements. Classification follows the documented ML thresholds: severe &lt;0.30×, high &lt;0.50×, moderate &lt;0.80×, otherwise low. Displayed clock times and sample-period boundaries use India Standard Time (IST, UTC+05:30); source timestamps remain UTC.</p></footer>
  </div>
}

function Kpi({ icon: Icon, label, value, detail, tone = 'teal' }: { icon: typeof Activity; label: string; value: string; detail: string; tone?: string }) {
  return <article className="ca-card ca-kpi"><div className="ca-kpi-head"><span>{label}</span><i className={tone}><Icon size={18}/></i></div><strong>{value}</strong><small>{detail}</small></article>
}

function Insight({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="ca-insight"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>
}

function SortButton({ label, sortKey, sort, onClick }: { label: string; sortKey: SortKey; sort: { key: SortKey; direction: 'asc' | 'desc' }; onClick: (key: SortKey) => void }) {
  const Icon = sort.key !== sortKey ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown
  return <button type="button" className="ca-sort" onClick={() => onClick(sortKey)}>{label}<Icon size={12}/></button>
}

function HourlyChart({ hourly, freeFlow }: { hourly: { hour: number; observedSpeed: number | null; freeFlowSpeed: number | null; sampleCount: number }[]; freeFlow: number | null }) {
  const points = hourly.filter(point => point.observedSpeed !== null)
  if (!points.length) return <div className="ca-empty">Hourly speed chart is unavailable for this filter combination.</div>
  const min = 0
  const max = Math.ceil(Math.max(40, freeFlow ?? 0, ...points.map(point => point.observedSpeed ?? 0)) / 10) * 10
  const x = (index: number) => 44 + index * (640 / (hourly.length - 1))
  const y = (speed: number) => 165 - (speed - min) / (max - min) * 135
  const observed = hourly.map((point, index) => point.observedSpeed === null ? null : `${x(index)},${y(point.observedSpeed)}`).filter(Boolean).join(' ')
  return <div className="ca-chart-wrap"><div className="ca-chart-legend"><span><i/>Average observed speed (km/h)</span><span><i className="freeflow"/>Free-flow reference ({freeFlow?.toFixed(1) ?? '—'} km/h)</span></div><svg viewBox="0 0 720 205" role="img" aria-label="Hourly average observed speed compared with free-flow reference, times shown in India Standard Time">
    {[0,1,2,3].map(index => { const value = max - index * max / 3; const lineY = y(value); return <g key={index}><line x1="44" x2="684" y1={lineY} y2={lineY} className="ca-gridline"/><text x="36" y={lineY + 4} textAnchor="end">{value.toFixed(0)}</text></g> })}
    {freeFlow !== null && <line x1="44" x2="684" y1={y(freeFlow)} y2={y(freeFlow)} className="ca-freeflow-line"/>}
    {observed && <polyline points={observed} className="ca-speed-line"/>}
    {hourly.map((point, index) => point.observedSpeed !== null ? <circle key={point.hour} cx={x(index)} cy={y(point.observedSpeed)} r="3.4" className={point.observedSpeed / (point.freeFlowSpeed ?? 1) < .5 ? 'ca-chart-dot slow' : 'ca-chart-dot'}><title>{String(point.hour).padStart(2, '0')}:00 · {point.observedSpeed.toFixed(1)} km/h · {point.sampleCount.toLocaleString()} samples</title></circle> : null)}
    {hourly.filter(point => point.hour % 2 === 0).map(point => <text key={point.hour} x={x(point.hour - 6)} y="192" textAnchor="middle">{String(point.hour).padStart(2, '0')}:00</text>)}
  </svg></div>
}

function timeLabel(time: CongestionTime) { return time === 'morning' ? 'morning peak 08:00–11:00 IST' : time === 'evening' ? 'evening peak 17:00–20:00 IST' : 'all day 06:00–22:00 IST' }
function levelLabel(level: CongestionSegmentView['congestionLevel']) { return level === 'low' ? 'Free-flowing' : level[0].toUpperCase() + level.slice(1) }
function highestCongestionArea(segments: CongestionSegmentView[]) {
  const areaRatios = new Map<string, number[]>()
  for (const segment of segments) areaRatios.set(segment.area, [...(areaRatios.get(segment.area) ?? []), segment.speedRatio])
  return [...areaRatios.entries()].map(([area, ratios]) => ({ area, ratio: ratios.reduce((sum, value) => sum + value, 0) / ratios.length })).sort((a, b) => a.ratio - b.ratio)[0]?.area ?? '—'
}
function peakSlowdown(hourly: { hour: number; observedSpeed: number | null; freeFlowSpeed: number | null }[]) {
  const slowest = hourly.filter(point => point.observedSpeed !== null && point.freeFlowSpeed).sort((a, b) => (a.observedSpeed! / a.freeFlowSpeed!) - (b.observedSpeed! / b.freeFlowSpeed!))[0]
  return slowest ? `${String(slowest.hour).padStart(2, '0')}:00 IST` : 'Unavailable'
}

