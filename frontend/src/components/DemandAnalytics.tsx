import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, CalendarDays, Clock3, Info, MapPin, Pause, Play, RotateCcw, TrendingUp } from 'lucide-react'
import { AttributionControl, Map as MapLibreMap, Popup, setWorkerUrl, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection, Point } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MobilityAreaFilter, MobilityVehicleFilter, type MobilityAreaOption, type MobilityVehicleOption } from './MobilityFilters'
import MobilityMapControls from './MobilityMapControls'
import { deriveDemandAnalytics, type DemandPipelineResult } from '../data/demandAnalytics'
import { filterDemoByArea, type DemoAreaId } from '../data/demandAnalyticsDemo'
import { selectDemandAnalyticsSource } from '../data/demandAnalyticsSource'
import { vehicleFilterOptions, vehicleTypeConfig, vehicleTypeLabel, type VehicleTypeId } from '../data/vehicleTypes'
import './DemandAnalytics.css'

setWorkerUrl(workerUrl)

const demandSourceId = 'demand-analytics-hourly-grid'
const demandLayerId = 'demand-analytics-intensity-circles'

const areaLabels: Record<DemoAreaId, string> = {
  south: 'South Pune (Swargate–Katraj)',
  west: 'West IT Corridor (Hinjawadi–Wakad)',
  central: 'Central Core (Kothrud–Deccan)',
  east: 'East Corridor (Pune Station–Hadapsar)',
}
const vehicles: MobilityVehicleOption[] = vehicleFilterOptions
const initialVehicleTypes = (): VehicleTypeId[] => vehicleTypeConfig.map(({ id }) => id)
const layerOptions = [
  { value: 'pickup', label: 'Pickup' },
  { value: 'dropoff', label: 'Drop-off' },
  { value: 'dwell_proxy', label: 'Dwell proxy' },
] as const
type Layer = typeof layerOptions[number]['value'] | 'all'
type Range = '7d' | '30d' | 'custom'

export default function DemandAnalytics({ apiData = null, loading = false, error }: { apiData?: DemandPipelineResult | null; loading?: boolean; error?: string }) {
  const [fetchedApiData, setFetchedApiData] = useState<DemandPipelineResult | null>(null)
  const [apiStatus, setApiStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading')
  const [apiError, setApiError] = useState('')
  const [area, setArea] = useState('all')
  const [vehicleTypes, setVehicleTypes] = useState<VehicleTypeId[]>(initialVehicleTypes)
  const [range, setRange] = useState<Range>('30d')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [layer, setLayer] = useState<Layer>('all')
  const [focusedHour, setFocusedHour] = useState(9)
  const [playing, setPlaying] = useState(false)
  const [heatVisible, setHeatVisible] = useState(true)
  const [mapStatus, setMapStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [mapError, setMapError] = useState('')
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const resolvedApiData = apiData ?? fetchedApiData
  const source = useMemo(() => selectDemandAnalyticsSource(resolvedApiData), [resolvedApiData])
  const pipeline = useMemo(() => source.kind === 'demo'
    ? filterDemoByArea(area as DemoAreaId | 'all')
    : source.pipeline, [source, area])
  const areaOptions: MobilityAreaOption[] = [
    { value: 'all', label: source.kind === 'demo' ? 'All Sample Areas' : 'All PMRC Zones' },
    ...Object.entries(areaLabels).map(([value, label]) => ({ value, label: source.kind === 'demo' ? `${label} · illustrative` : label, disabled: source.kind !== 'demo' })),
  ]

  useEffect(() => {
    if (apiData) return
    const api = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, "")
    const demoKey = (import.meta.env.VITE_DEMO_API_KEY as string | undefined)?.trim()
    if (!api || !demoKey) {
      queueMicrotask(() => setApiStatus('error'))
      queueMicrotask(() => setApiError(!api ? 'VITE_API_BASE_URL is missing' : 'VITE_DEMO_API_KEY is missing'))
      return
    }
    void fetch(`${api}/api/v1/network/aggregate`, {
      headers: { "X-InTraSense-Demo-Key": demoKey },
    })
      .then(async response => {
        if (!response.ok) throw new Error(`Network request failed (${response.status})`)
        const data = await response.json() as DemandPipelineResult
        setFetchedApiData({
          ...data,
          metadata: {
            synthetic_prototype: false,
            demand_semantics: 'Persisted pipeline demand_hourly records',
          },
        })
        setApiStatus(Array.isArray(data.demand_hourly) && data.demand_hourly.length ? 'ready' : 'empty')
      })
      .catch((reason: unknown) => {
        setFetchedApiData(null)
        setApiStatus('error')
        setApiError(reason instanceof Error ? reason.message : 'Network aggregate request failed')
      })
  }, [apiData])

  const view = useMemo(() => deriveDemandAnalytics(pipeline, {
    vehicleTypes,
    eventKind: layer,
    startDate: range === 'custom' ? customStart || undefined : undefined,
    endDate: range === 'custom' ? customEnd || undefined : undefined,
    focusedHour,
    periodDays: range === '7d' ? 7 : 30,
  }), [pipeline, vehicleTypes, layer, range, customStart, customEnd, focusedHour])
  const dwellView = useMemo(() => deriveDemandAnalytics(pipeline, {
    vehicleTypes,
    eventKind: 'dwell_proxy',
    startDate: range === 'custom' ? customStart || undefined : undefined,
    endDate: range === 'custom' ? customEnd || undefined : undefined,
    focusedHour,
    periodDays: range === '7d' ? 7 : 30,
  }), [pipeline, vehicleTypes, range, customStart, customEnd, focusedHour])

  const demandGeoJson = useMemo<FeatureCollection<Point, { grid: string; eventCount: number; intensity: number; eventKind: string; hour: number; vehicleTypes: string }>>(() => {
    const maxCount = Math.max(1, ...view.focusedZones.map(cell => cell.eventCount))
    return {
      type: 'FeatureCollection',
      features: view.focusedZones.map(cell => ({
        type: 'Feature',
        properties: {
          grid: cell.id,
          eventCount: cell.eventCount,
          intensity: cell.eventCount / maxCount,
          eventKind: layerLabel(layer),
          hour: focusedHour,
          vehicleTypes: vehicleTypes.length === vehicleTypeConfig.length ? 'All selected vehicle types' : vehicleTypes.map(vehicleTypeLabel).join(', ') || 'No vehicle types selected',
        },
        geometry: { type: 'Point', coordinates: [cell.gridLon + .001, cell.gridLat + .001] },
      })),
    }
  }, [view.focusedZones, layer, focusedHour, vehicleTypes])
  const demandGeoJsonRef = useRef(demandGeoJson)
  const heatVisibleRef = useRef(heatVisible)
  const areaRef = useRef(area)
  const recenterMap = useCallback(() => {
    const centers: Record<string, [number, number]> = {
      all: [73.8567, 18.5204],
      south: [73.853, 18.492],
      west: [73.742, 18.582],
      central: [73.815, 18.515],
      east: [73.885, 18.525],
    }
    mapRef.current?.flyTo({ center: centers[area] ?? centers.all, zoom: area === 'all' ? 10.5 : 12, essential: true })
  }, [area])

  useEffect(() => {
    demandGeoJsonRef.current = demandGeoJson
    const source = mapRef.current?.getSource(demandSourceId)
    if (source?.type === 'geojson') (source as GeoJSONSource).setData(demandGeoJson)
  }, [demandGeoJson])

  useEffect(() => {
    heatVisibleRef.current = heatVisible
    const map = mapRef.current
    if (map?.getLayer(demandLayerId)) map.setLayoutProperty(demandLayerId, 'visibility', heatVisible ? 'visible' : 'none')
  }, [heatVisible])

  useEffect(() => {
    areaRef.current = area
    recenterMap()
  }, [area, recenterMap])

  useEffect(() => {
    const container = mapNode.current
    if (!container) return
    setMapStatus('loading')
    setMapError('')
    const map = new MapLibreMap({
      container,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [73.8567, 18.5204],
      zoom: 10.5,
      attributionControl: false,
    })
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    let styleLoaded = false
    const handleMapError = (event: { error: unknown }) => {
      if (!styleLoaded) {
        const detail = event.error instanceof Error ? event.error.message : String(event.error)
        setMapError(detail)
        setMapStatus('error')
      }
    }
    const handlePointClick = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]
      if (!feature?.properties) return
      const properties = feature.properties
      const content = document.createElement('div')
      content.className = 'da-cell-popup'
      const title = document.createElement('strong')
      title.textContent = `Grid ${String(properties.grid)}`
      const count = document.createElement('span')
      count.textContent = `${Number(properties.eventCount).toLocaleString()} ${source.kind === 'demo' || view.syntheticPrototype ? 'sample ' : ''}events`
      const details = document.createElement('small')
      details.textContent = `${String(properties.eventKind)} · ${istHourLabel(Number(properties.hour))} · ${String(properties.vehicleTypes)}`
      content.append(title, count, details)
      popupRef.current?.remove()
      popupRef.current = new Popup({ closeButton: true, closeOnClick: false, offset: 12 }).setLngLat(event.lngLat).setDOMContent(content).addTo(map)
    }
    const handleLoad = () => {
      styleLoaded = true
      setMapStatus('ready')
      setMapError('')
      map.addSource(demandSourceId, { type: 'geojson', data: demandGeoJsonRef.current })
      map.addLayer({
        id: demandLayerId,
        type: 'circle',
        source: demandSourceId,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['get', 'intensity'], 0, 8, 1, 27],
          'circle-color': ['interpolate', ['linear'], ['get', 'intensity'], 0, '#54b2a3', .45, '#efa34b', 1, '#df584a'],
          'circle-opacity': .7,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 1.5,
        },
      })
      map.on('click', demandLayerId, handlePointClick)
      map.on('mouseenter', demandLayerId, () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', demandLayerId, () => { map.getCanvas().style.cursor = '' })
      const currentArea = areaRef.current
      if (currentArea !== 'all') {
        const centers: Record<string, [number, number]> = { south: [73.853, 18.492], west: [73.742, 18.582], central: [73.815, 18.515], east: [73.885, 18.525] }
        map.jumpTo({ center: centers[currentArea] ?? [73.8567, 18.5204], zoom: 12 })
      }
      map.setLayoutProperty(demandLayerId, 'visibility', heatVisibleRef.current ? 'visible' : 'none')
      map.resize()
    }
    map.on('error', handleMapError)
    map.on('load', handleLoad)
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(container)
    const resizeFrame = window.requestAnimationFrame(() => map.resize())
    return () => {
      window.cancelAnimationFrame(resizeFrame)
      observer.disconnect()
      map.off('error', handleMapError)
      map.off('load', handleLoad)
      map.off('click', demandLayerId, handlePointClick)
      popupRef.current?.remove()
      popupRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [source.kind, view.syntheticPrototype])

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => setFocusedHour(hour => (hour + 1) % 24), 800)
    return () => window.clearInterval(timer)
  }, [playing])

  const resetDemoView = () => {
    setPlaying(false)
    setArea('all')
    setVehicleTypes(initialVehicleTypes())
    setRange('30d')
    setCustomStart('')
    setCustomEnd('')
    setLayer('all')
    setFocusedHour(9)
    setHeatVisible(true)
    mapRef.current?.flyTo({ center: [73.8567, 18.5204], zoom: 10.5, essential: true })
  }

  const kpis = [
    { label: `Total ${source.kind === 'demo' || view.syntheticPrototype ? 'Sample ' : ''}Demand Events`, value: view.totalEvents?.toLocaleString() ?? '—', note: view.totalEvents === null ? 'Waiting for demand_hourly data' : 'Filtered hourly event aggregation · not passenger counts', icon: Activity },
    { label: 'Highest Demand Hour', value: view.highestHour === null ? '—' : istHourLabel(view.highestHour), note: view.highestHour === null ? 'No hourly records available' : 'Derived from filtered hourly records · IST', icon: Clock3 },
    { label: 'Most Active Grid Cell · Selected Hour', value: view.mostActiveGrid?.id ?? '—', note: view.mostActiveGrid ? `${view.mostActiveGrid.eventCount.toLocaleString()} sample events · coordinate cell` : 'Zone ranking unavailable', icon: MapPin },
    { label: 'Weekday vs Weekend', value: view.weekProfileAvailable ? `${difference(view.weekProfile)}%` : '—', note: view.weekProfileAvailable ? 'Average daily profile difference' : 'Needs multiple weekday and weekend dates', icon: CalendarDays },
  ]

  return <div className="live-mobility demand-analytics">
    <div className="da-main">
      <section className="da-heading">
        <div><div className="da-title-row"><h1>Demand Analytics</h1><span className={`da-badge ${source.kind === 'demo' ? 'demo' : ''}`}><i />{source.kind === 'demo' ? 'SYNTHETIC DEMO DATA' : view.syntheticPrototype ? 'SYNTHETIC SAMPLE DATA · API' : 'API + SIMULATED REPLAY'}</span></div>
          <p>Explore pickup and drop-off demand patterns across Pune's informal transit network.</p>
          <small>{source.kind === 'demo' ? 'Simulated deterministic demonstration values — not actual passenger counts or validated field observations.' : `${view.syntheticPrototype ? 'Synthetic pipeline prototype · ' : ''}${pipeline.metadata?.demand_semantics ?? view.demandSemantics}`}</small>
        </div>
        <div className={`da-source-state ${error || apiStatus==='error' ? 'error' : source.kind === 'demo' ? 'demo-source' : ''}`}><Info size={15}/><span>{loading || apiStatus==='loading' ? 'Loading demand analytics…' : error || apiStatus==='error' ? (error ?? (apiError || 'Network aggregate request failed')) : source.reason}</span></div>
      </section>

      <section className="lm-filter-bar da-filterbar" aria-label="Demand analytics filters">
        <div className="da-filter-field"><MobilityAreaFilter id="da-area" value={area} options={areaOptions} onChange={setArea}/><span className="da-filter-note">{source.kind === 'demo' ? 'Illustrative groupings used only by the synthetic demo fixture; not administrative boundaries.' : 'Zone boundaries are not included in the API demand data contract.'}</span></div>
        <MobilityVehicleFilter options={vehicles} selected={vehicleTypes} onToggle={type => setVehicleTypes(current => current.includes(type) ? current.filter(item => item !== type) : [...current, type])}/>
        <div className="da-date-filter"><label htmlFor="da-date-range">Date Range</label><select id="da-date-range" value={range} onChange={event => setRange(event.target.value as Range)}><option value="7d">Last 7 Days</option><option value="30d">Last 30 Days</option><option value="custom">Custom Range</option></select></div>
        {range === 'custom' && <div className="da-custom-dates"><label>From <input aria-label="Start date" type="date" value={customStart} max={customEnd || undefined} onChange={event => setCustomStart(event.target.value)}/></label><label>To <input aria-label="End date" type="date" value={customEnd} min={customStart || undefined} onChange={event => setCustomEnd(event.target.value)}/></label></div>}
      </section>

      <section className="da-kpis" aria-label="Filtered sample demand indicators">{kpis.map(({ label, value, note, icon: Icon }) => <article className="da-card da-kpi" key={label}><div className="da-kpi-icon"><Icon size={17}/></div><span className="da-eyebrow">{label}</span><strong>{value}</strong><small>{note}</small></article>)}</section>

      <section className="da-primary-grid" aria-label="Demand map and insights">
        <article className="da-card da-map-card">
          <div className="da-card-head"><div><h2>Pickup &amp; Drop-off Demand Density</h2><p>{view.demandSemantics}</p></div><div className="da-layer-tabs" role="group" aria-label="Demand event layer"><button type="button" className={layer === 'all' ? 'active' : ''} aria-pressed={layer === 'all'} onClick={() => setLayer('all')}>All</button>{layerOptions.map(option => <button key={option.value} type="button" className={layer === option.value ? 'active' : ''} aria-pressed={layer === option.value} onClick={() => setLayer(option.value)}>{option.label}</button>)}</div></div>
          <div className="lm-map-card da-map-frame">
            <div ref={mapNode} className="da-map-canvas" role="application" aria-label="Interactive geographical map of Pune with synthetic demand intensity overlay" />
            <div className="da-map-hud"><strong>{layerLabel(layer)} · {String(focusedHour).padStart(2, '0')}:00</strong><span>{source.kind === 'demo' ? 'SYNTHETIC DEMO' : view.syntheticPrototype ? 'SYNTHETIC PROTOTYPE' : 'DEMAND DATA'} · {view.available ? `${view.focusedHourEvents?.toLocaleString() ?? '0'} ${source.kind === 'demo' || view.syntheticPrototype ? 'sample ' : ''}events` : 'NO AGGREGATES AVAILABLE'}</span></div>
            <MobilityMapControls onZoomIn={() => mapRef.current?.zoomIn({ duration: 250 })} onZoomOut={() => mapRef.current?.zoomOut({ duration: 250 })} onReset={recenterMap} onToggle={() => setHeatVisible(value => !value)} togglePressed={heatVisible} toggleLabel="Toggle demand heatmap"/>
            {mapStatus !== 'ready' && <div className={`da-map-status ${mapStatus === 'error' ? 'error' : ''}`} role={mapStatus === 'error' ? 'alert' : 'status'}>{mapStatus === 'error' ? `Geographical map unavailable: ${mapError || 'map tiles could not be loaded'}` : 'Loading geographical map tiles…'}</div>}
            <div className="da-map-legend"><span className="da-eyebrow">Relative event intensity · selected hour</span><div><span>Low</span><i/><span>High</span></div></div>
            {!view.available && <div className="da-map-empty">{loading || apiStatus==='loading' ? <Activity size={21} className="da-loading-icon"/> : <MapPin size={21}/>}<strong>{loading || apiStatus==='loading' ? 'Loading demand map' : error || apiStatus==='error' ? 'Demand map could not be loaded' : 'Demand map awaiting pipeline results'}</strong><span>{error ?? (apiStatus==='error' ? (apiError || 'Network aggregate request failed') : 'No persisted demand_hourly records are available from the backend.')}</span></div>}
            {view.available && view.focusedZones.length === 0 && <div className="da-map-empty"><strong>No events match this hour and filter selection</strong><span>Choose another hour or adjust vehicle and event type.</span></div>}
            <div className="da-map-note">{source.kind === 'demo' ? 'Synthetic demo distribution · not passenger counts' : view.syntheticPrototype ? 'Synthetic event distribution · not confirmed passenger counts' : 'Event distribution · not confirmed passenger boardings'} · © OpenFreeMap</div>
          </div>
            <div className="da-playback"><div className="da-play-actions"><button type="button" className="da-play" onClick={() => setPlaying(true)} aria-label="Play hourly demand"><Play size={14}/>Play</button><button type="button" onClick={() => setPlaying(false)} aria-label="Pause demand playback"><Pause size={14}/>Pause</button><button type="button" onClick={resetDemoView} aria-label="Reset filters and selected time to default view"><RotateCcw size={14}/>Reset</button></div><div className="da-time-slider"><span>05:30 IST</span><input type="range" min="0" max="23" step="1" value={focusedHour} aria-label="Selected UTC hour of day" onChange={event => setFocusedHour(Number(event.target.value))}/><span>04:30 IST</span></div><strong className="da-time-readout">{istHourLabel(focusedHour)}</strong><div className="da-peak-tags">{view.peakWindow ? <span>Derived peak · {hourRange(view.peakWindow.start, view.peakWindow.end)}</span> : <span>Peak window unavailable</span>}</div></div>
        </article>
        <aside className="da-card da-insights"><div className="da-card-head"><div><h2>Demand Insights</h2><p>Derived from the currently filtered aggregation</p></div><TrendingUp size={18}/></div>{view.insights.length ? view.insights.map((insight, index) => <div className="da-insight" key={`${index}-${insight}`}><span className="da-insight-dot"/><p>{formatInsight(insight)}</p></div>) : <div className="da-inline-empty">Insights will appear when a demand aggregation is available for this selection.</div>}<span className="da-prototype-label">{view.syntheticPrototype || !pipeline ? 'SYNTHETIC PROTOTYPE DATA' : 'PIPELINE DERIVED'}</span></aside>
      </section>

      <section className="da-peak-grid" aria-label="Peak period summaries"><PeakCard title="Morning peak period · derived" value={view.morningPeak ? hourRange(view.morningPeak.start, view.morningPeak.end) : '—'} note={view.morningPeak ? `${view.morningPeak.events.toLocaleString()} filtered ${source.kind === 'demo' || view.syntheticPrototype ? 'sample ' : ''}events · strongest two-hour AM window` : 'Awaiting sufficient hourly demand data'}/><PeakCard title="Evening peak period · derived" value={view.eveningPeak ? hourRange(view.eveningPeak.start, view.eveningPeak.end) : '—'} note={view.eveningPeak ? `${view.eveningPeak.events.toLocaleString()} filtered ${source.kind === 'demo' || view.syntheticPrototype ? 'sample ' : ''}events · strongest two-hour PM window` : 'Awaiting sufficient hourly demand data'}/><PeakCard title="Top high-demand grids" value={view.rankedZones[0]?.id ?? '—'} note={view.rankedZones[0] ? `${view.rankedZones[0].eventCount.toLocaleString()} ${source.kind === 'demo' || view.syntheticPrototype ? 'sample ' : ''}events · coordinate grid` : 'Grid ranking appears when demand data is available'}/></section>

      <section className="da-analysis-grid" aria-label="Congestion and formal stop gap analysis">
        <article className="da-card da-chart-card"><ChartHeading title="Congestion Segments" subtitle="API speed_ratio values from persisted network aggregation"/>{resolvedApiData?.congestion_segments?.length ? <div className="da-zone-list">{resolvedApiData.congestion_segments.slice(0, 8).map((segment, index) => <div className="da-zone-row" key={`${segment.road_segment_id ?? index}-${index}`}><div><strong>{segment.road_segment_id ?? 'Unnamed segment'}</strong><span>{segment.congestion_level ?? 'unknown'} · ratio {segment.speed_ratio?.toFixed(2) ?? '—'}</span></div><div className="da-zone-track"><i style={{ width: `${Math.max(0, Math.min(100, (segment.speed_ratio ?? 0) * 100))}%` }}/></div></div>)}</div> : <EmptyState title={apiStatus==='loading'?'Loading congestion segments':apiStatus==='error'?'Congestion API request failed':'No congestion segments available'} detail={apiStatus==='error'?'Check the local API and demo key.':'The aggregate response contains no congestion_segments.'}/>}</article>
        <article className="da-card da-chart-card"><ChartHeading title="Formal Stop Gap Analysis" subtitle="API gap_flag values from the sourced formal-stop buffer"/>{resolvedApiData?.gap_analysis?.length ? <div className="da-zone-list">{resolvedApiData.gap_analysis.filter(row => row.gap_flag).slice(0, 8).map((row, index) => <div className="da-zone-row" key={`${row.lat ?? index}-${row.lon ?? index}`}><div><strong>{row.lat?.toFixed(4)}, {row.lon?.toFixed(4)}</strong><span>{row.nearest_formal_stop_m?.toFixed(0) ?? '—'} m nearest formal stop</span></div><div className="da-zone-track"><i style={{ width: `${Math.max(0, Math.min(100, (row.nearest_formal_stop_m ?? 0) / 10))}%` }}/></div></div>)}</div> : <EmptyState title={apiStatus==='loading'?'Loading gap analysis':apiStatus==='error'?'Gap API request failed':'No formal-stop gaps available'} detail={apiStatus==='error'?'Check the local API and demo key.':'The aggregate response contains no gap_analysis rows.'}/>}</article>
      </section>

      <section className="da-analysis-grid" aria-label="Demand analysis charts">
        <article className="da-card da-chart-card"><ChartHeading title="Hourly Sample Demand Events" subtitle={`24-hour IST profile · selected ${layerLabel(layer).toLowerCase()} layer · sample events, not passenger counts`}/>{view.totalEvents !== null ? <><div className="da-hour-chart"><div className="da-axis-label">Events</div><div className="da-hour-bars">{view.hourly.map(point => <div className={`da-hour-bar ${point.hour === focusedHour ? 'focused' : ''} ${isPeakHour(point.hour, view.peakWindow) ? 'peak' : ''}`} key={point.hour} style={{ height: `${Math.max(point.eventCount ? 4 : 0, point.eventCount / Math.max(1, ...view.hourly.map(item => item.eventCount)) * 100)}%` }} title={`${istHourLabel(point.hour)} · ${point.eventCount} sample events`}><span>{point.eventCount}</span></div>)}</div></div><div className="da-x-labels"><span>05:30</span><span>11:30</span><span>17:30</span><span>23:30</span><span>04:30</span></div></> : <EmptyState title={loading ? 'Loading hourly curve' : error ? 'Hourly curve could not be loaded' : view.available ? 'No demand records match these filters' : 'Hourly curve unavailable'} detail={error ?? (view.available ? 'Adjust the date, vehicle type, or event layer.' : 'The backend does not expose persisted demand_hourly records yet.')}/>}</article>
        <article className="da-card da-chart-card"><ChartHeading title="Weekday vs Weekend Profile" subtitle={`Average daily ${source.kind === 'demo' || view.syntheticPrototype ? 'sample ' : ''}event activity across dayparts`}/><div className="da-series-legend"><span><i className="weekday"/>Weekday average</span><span><i className="weekend"/>Weekend average</span></div>{view.weekProfileAvailable ? <div className="da-comparison">{view.weekProfile.map(point => { const max = Math.max(1, ...view.weekProfile.flatMap(item => [item.weekday, item.weekend])); return <div className="da-period" key={point.period}><div className="da-group-bars"><i className="weekday" style={{ height: `${point.weekday / max * 100}%` }} title={`${point.period} weekday average: ${point.weekday.toFixed(1)}`}/><i className="weekend" style={{ height: `${point.weekend / max * 100}%` }} title={`${point.period} weekend average: ${point.weekend.toFixed(1)}`}/></div><span>{point.period}</span></div> })}</div> : <EmptyState title="Comparison needs more date coverage" detail="At least two distinct weekdays and two weekend dates are needed to compare average daily profiles."/>}</article>
      </section>

      <section className="da-analysis-grid da-lower-grid" aria-label="Zone density">
        <article className="da-card da-chart-card"><ChartHeading title="Dwell-Based Proxy Demand Density by Grid" subtitle={`Top coordinate cells · ${String(focusedHour).padStart(2, '0')}:00 · dwell events are a proxy, not confirmed boardings`}/>{dwellView.focusedZones.length ? <div className="da-zone-list">{dwellView.focusedZones.slice(0, 6).map(zone => <div className="da-zone-row" key={zone.id}><div><strong>Grid {zone.id}</strong><span>{zone.eventCount.toLocaleString()} {source.kind === 'demo' || view.syntheticPrototype ? 'sample ' : ''}dwell events</span></div><div className="da-zone-track"><i style={{ width: `${zone.eventCount / dwellView.focusedZones[0].eventCount * 100}%` }}/></div></div>)}</div> : <EmptyState title="No ranked grid cells available" detail="Zone density requires filtered dwell_proxy records for the selected hour. Grid coordinates remain unnamed; no administrative areas are inferred."/>}</article>
      </section>
      <p className="da-data-footnote">{source.kind === 'demo' ? `${view.sourceRecordCount.toLocaleString()} deterministic hourly grid records · synthetic demo only. Values are recalculated from the fixture and selected filters.` : `${view.sourceRecordCount.toLocaleString()} hourly grid records received from pipeline data.`} Date filtering uses UTC bucket timestamps. The fixture's area labels are illustrative groupings only; real API area options remain disabled until supported zone boundaries or grid-to-zone mappings are available.</p>
    </div>
  </div>
}

function PeakCard({title,value,note}:{title:string;value:string;note:string}) { return <article className="da-card da-peak-card"><span className="da-eyebrow">{title}</span><strong>{value}</strong><small>{note}</small></article> }
function ChartHeading({title,subtitle}:{title:string;subtitle:string}) { return <div className="da-chart-heading"><div><h2>{title}</h2><p>{subtitle}</p></div></div> }
function EmptyState({title,detail}:{title:string;detail:string}) { return <div className="da-empty-state"><strong>{title}</strong><span>{detail}</span></div> }
function difference(profile: {weekday:number;weekend:number}[]) { const weekday=profile.reduce((sum,item)=>sum+item.weekday,0); const weekend=profile.reduce((sum,item)=>sum+item.weekend,0); return weekday ? Math.round((weekday-weekend)/weekday*100) : 0 }
function layerLabel(layer: Layer) { return layer === 'all' ? 'All demand events' : layer === 'dwell_proxy' ? 'Dwell-based proxy' : layer === 'dropoff' ? 'Drop-off demand' : 'Pickup demand' }
function istTime(hour:number) {
  const minutes = ((hour * 60) + 330) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2,'0')}:${String(minutes % 60).padStart(2,'0')}`
}
function istHourLabel(hour:number) { return `${istTime(hour)} IST` }
function hourRange(start:number,end:number) { return `${istTime(start)}–${istTime(end)} IST` }
function formatInsight(insight:string) {
  const match = insight.match(/highest in the (\d{2}):00 hour/)
  if (!match) return insight
  const hour = Number(match[1])
  return insight.replace(match[0], `highest in the ${istTime(hour)}–${istTime(hour + 1)} IST interval`)
}
function isPeakHour(hour:number,peak:{start:number;end:number}|null) { return !!peak && hour >= peak.start && hour < peak.end }
