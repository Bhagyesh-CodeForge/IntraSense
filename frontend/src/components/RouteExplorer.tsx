import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Search } from 'lucide-react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import './RouteExplorer.css'
import { candidateGeoJson, type CandidateRoute } from '../data/routeExplorerSamples'
import { MobilityAreaFilter, MobilityVehicleFilter, type MobilityAreaOption, type MobilityVehicleOption } from './MobilityFilters'
import MobilityMapControls from './MobilityMapControls'
import { isVehicleTypeId, vehicleFilterOptions, vehicleTypeLabel } from '../data/vehicleTypes'

setWorkerUrl(workerUrl)
const sourceId = 'route-explorer-candidates'
const stopSourceId = 'route-explorer-stops'
const apiStopSourceId = 'route-explorer-api-stops'
const overlayId = 'route-explorer-illustrative-overlay'
const areaOptions: MobilityAreaOption[] = [
  { value: 'all', label: 'All PMRC Zones' },
  { value: 'South Pune', label: 'South Pune (Swargate–Katraj)' },
  { value: 'West IT Corridor', label: 'West IT Corridor (Hinjawadi–Wakad)' },
  { value: 'Central Core', label: 'Central Core (Kothrud–Deccan)' },
  { value: 'East Corridor', label: 'East Corridor (Pune Station–Hadapsar)' },
]
const vehicleOptions: MobilityVehicleOption[] = vehicleFilterOptions

function routeLengthKm(coordinates: [number, number][]): number {
  let total = 0
  for (let index = 1; index < coordinates.length; index += 1) {
    const [lon1, lat1] = coordinates[index - 1]
    const [lon2, lat2] = coordinates[index]
    const dLat = (lat2 - lat1) * Math.PI / 180
    const dLon = (lon2 - lon1) * Math.PI / 180
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2
    total += 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  }
  return total
}

export default function RouteExplorer() {
  const [selectedId, setSelectedId] = useState('PC-01')
  const [area, setArea] = useState('all')
  const [vehicleTypes, setVehicleTypes] = useState(vehicleOptions.map(({ name }) => name))
  const [period, setPeriod] = useState<'7D' | '30D'>('30D')
  const [overlay, setOverlay] = useState(false)
  const overlayRef = useRef(overlay)
  const [query, setQuery] = useState('')
  const [apiRoutes, setApiRoutes] = useState<CandidateRoute[]>([])
  const [apiStops, setApiStops] = useState<Array<{ stop_candidate_id?: string; lat?: number; lon?: number }>>([])
  const [apiStatus, setApiStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading')
  const [apiError, setApiError] = useState('')
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const [corridorsVisible, setCorridorsVisible] = useState(true)
  const corridorsVisibleRef = useRef(corridorsVisible)
  const sourceRoutes = useMemo(
    () => apiRoutes,
    [apiRoutes],
  )
  const routesRef = useRef(sourceRoutes)
  const selectedIdRef = useRef(selectedId)
  const visibleRoutes = useMemo(() => sourceRoutes.filter(route =>
    (area === 'all' || route.area === area) &&
    route.vehicles.some(type => vehicleTypes.includes(type)) &&
    `${route.id} ${route.name}`.toLowerCase().includes(query.trim().toLowerCase())
  ), [area, vehicleTypes, query, sourceRoutes])
  const selected = visibleRoutes.find(route => route.id === selectedId) ?? visibleRoutes[0]

  useEffect(() => {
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
        const data = await response.json() as {
          routes?: Array<{
            route_id?: string
            trip_count?: number
            vehicle_types?: string[]
            centerline?: number[][]
          }>
          stops?: Array<{
            stop_candidate_id?: string
            lat?: number
            lon?: number
          }>
        }
        const stops = data.stops ?? []
        const routes = (data.routes ?? []).map((route, index): CandidateRoute => {
          const coordinates = (route.centerline ?? []).map(point => [point[1], point[0]] as [number, number])
          const vehicles = (route.vehicle_types ?? []).filter(isVehicleTypeId)
          return {
            id: route.route_id ?? `R${index + 1}`,
            name: `Discovered Route ${route.route_id ?? `R${index + 1}`}`,
            area: 'all',
            trips: route.trip_count ?? 0,
            stopCount: stops.length,
            vehicles,
            lengthKm: routeLengthKm(coordinates),
            color: ['#0f8b7d','#5550d9','#d17a20','#2979a5'][index % 4],
            coordinates,
            stops: [],
          }
        })
        setApiRoutes(routes)
        setApiStops(stops)
        setApiStatus(routes.length ? 'ready' : 'empty')
        if (routes[0]) setSelectedId(routes[0].id)
      })
      .catch((reason: unknown) => {
        setApiRoutes([])
        setApiStops([])
        setApiStatus('error')
        setApiError(reason instanceof Error ? reason.message : 'Network aggregate request failed')
      })
  }, [])

  useEffect(() => { routesRef.current = sourceRoutes }, [sourceRoutes])
  useEffect(() => { selectedIdRef.current = selectedId }, [selectedId])

  useEffect(() => {
    if (!mapNode.current) return
    const map = new MapLibreMap({ container: mapNode.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [73.8567,18.5204], zoom: 10.5, attributionControl: false })
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    const onLoad = () => {
      map.addSource(sourceId, { type: 'geojson', data: candidateGeoJson(routesRef.current) })
      map.addSource(stopSourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: routesRef.current.flatMap(route => route.stops.map((stop, index) => ({ type: 'Feature' as const, properties: { routeId: route.id, stopName: stop.name, sequence: index + 1 }, geometry: { type: 'Point' as const, coordinates: stop.coordinates } }))) } })
      map.addSource(apiStopSourceId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({ id: 'route-explorer-lines-muted', type: 'line', source: sourceId, layout: { visibility: corridorsVisibleRef.current ? 'visible' : 'none' }, paint: { 'line-color': ['get','color'], 'line-width': 3, 'line-opacity': 0.46 } })
      map.addLayer({ id: 'route-explorer-lines-selected', type: 'line', source: sourceId, filter: ['==',['get','routeId'],selectedIdRef.current], layout: { visibility: corridorsVisibleRef.current ? 'visible' : 'none' }, paint: { 'line-color': '#0f8b7d', 'line-width': 6, 'line-opacity': 0.95 } })
      map.addLayer({ id: 'route-explorer-stops', type: 'circle', source: stopSourceId, filter: ['==',['get','routeId'],selectedIdRef.current], layout: { visibility: corridorsVisibleRef.current ? 'visible' : 'none' }, paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#0f8b7d', 'circle-stroke-width': 2 } })
      map.addLayer({ id: 'route-explorer-api-stops', type: 'circle', source: apiStopSourceId, layout: { visibility: corridorsVisibleRef.current ? 'visible' : 'none' }, paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#0f8b7d', 'circle-stroke-width': 2 } })
      map.addSource(overlayId, { type:'geojson', data: { type:'FeatureCollection', features:[
        {type:'Feature',properties:{label:'Illustrative network overlay'},geometry:{type:'LineString',coordinates:[[73.78,18.48],[73.83,18.52],[73.88,18.54],[73.93,18.51]]}},
        {type:'Feature',properties:{label:'Illustrative network overlay'},geometry:{type:'LineString',coordinates:[[73.82,18.58],[73.85,18.53],[73.86,18.49]]}},
      ]} })
      map.addLayer({ id:'route-explorer-overlay-line', type:'line', source:overlayId, layout:{visibility:overlayRef.current?'visible':'none'}, paint:{'line-color':'#64748b','line-width':2,'line-dasharray':[2,2],'line-opacity':0.7} })
      map.resize()
    }
    map.on('load', onLoad)
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(mapNode.current)
    const resize = requestAnimationFrame(() => map.resize())
    return () => { cancelAnimationFrame(resize); observer.disconnect(); map.off('load', onLoad); map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const source = map.getSource(sourceId) as GeoJSONSource | undefined
    source?.setData(candidateGeoJson(sourceRoutes))
    const stopSource = map.getSource(stopSourceId) as GeoJSONSource | undefined
    stopSource?.setData({
      type: 'FeatureCollection',
      features: sourceRoutes.flatMap(route => route.stops.map((stop, index) => ({
        type: 'Feature' as const,
        properties: { routeId: route.id, stopName: stop.name, sequence: index + 1 },
        geometry: { type: 'Point' as const, coordinates: stop.coordinates },
      }))),
    })
  }, [sourceRoutes])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const source = map.getSource(apiStopSourceId) as GeoJSONSource | undefined
    source?.setData({
      type: 'FeatureCollection',
      features: apiStops.flatMap(stop => (
        typeof stop.lat === 'number' && typeof stop.lon === 'number'
          ? [{
              type: 'Feature' as const,
              properties: { stopId: stop.stop_candidate_id ?? '' },
              geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] },
            }]
          : []
      )),
    })
  }, [apiStops])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.getLayer('route-explorer-lines-selected')) return
    if (selected) {
      map.setFilter('route-explorer-lines-selected', ['==',['get','routeId'],selected.id])
      map.setFilter('route-explorer-stops', ['==',['get','routeId'],selected.id])
      map.setPaintProperty('route-explorer-lines-selected','line-color',selected.color)
      map.setPaintProperty('route-explorer-stops','circle-stroke-color',selected.color)
      const bounds = selected.coordinates.reduce((b, point) => b.extend(point as [number,number]), new LngLatBounds())
      map.fitBounds(bounds, { padding: 80, maxZoom: 13, duration: 500 })
    } else { map.setFilter('route-explorer-lines-selected', ['==',['get','routeId'],'']); map.setFilter('route-explorer-stops', ['==',['get','routeId'],'']) }
  }, [selected])

  useEffect(() => { overlayRef.current=overlay; const map=mapRef.current; if (map?.getLayer('route-explorer-overlay-line')) map.setLayoutProperty('route-explorer-overlay-line','visibility',overlay?'visible':'none') }, [overlay])
  useEffect(() => { corridorsVisibleRef.current=corridorsVisible; const map=mapRef.current; for (const layer of ['route-explorer-lines-muted','route-explorer-lines-selected','route-explorer-stops']) if (map?.getLayer(layer)) map.setLayoutProperty(layer,'visibility',corridorsVisible?'visible':'none') }, [corridorsVisible])

  const exportGeoJson = () => {
    const blob = new Blob([JSON.stringify(candidateGeoJson(visibleRoutes), null, 2)], { type:'application/geo+json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a'); anchor.href=url; anchor.download='intrasense-sample-candidate-routes.geojson'; anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="route-explorer">
    <div className="re-heading"><div><div className="re-title-row"><h1>Route Explorer</h1><span className="re-badge"><i />SIMULATED REPLAY DATA</span></div><p>API routes and stop candidates from persisted network aggregation. Replayed trips are simulated; real phone trips remain real.</p></div><button className="re-button" onClick={exportGeoJson}><Download size={15}/>Export GeoJSON</button></div>
    <section className="re-filters" aria-label="Route filters">
      <MobilityAreaFilter id="re-area" value={area} options={areaOptions} onChange={setArea} />
      <MobilityVehicleFilter options={vehicleOptions} selected={vehicleTypes} onToggle={type => setVehicleTypes(current => current.includes(type) ? current.filter(item => item !== type) : [...current, type])} />
      <div className="re-period"><span>Observation period</span><div><button aria-pressed={period==='7D'} onClick={()=>setPeriod('7D')}>Last 7D</button><button aria-pressed={period==='30D'} onClick={()=>setPeriod('30D')}>Last 30D</button></div></div>
      <label className="re-toggle"><input type="checkbox" checked={overlay} onChange={e=>setOverlay(e.target.checked)}/><span>Show illustrative PMPML/Metro overlay</span></label>
    </section>
    <section className="re-workspace">
      <div className="re-map-card"><div ref={mapNode} className="re-map" role="application" aria-label="Map of synthetic candidate transit corridors in Pune"/><div className="re-map-hud"><strong>{selected ? `${selected.id} · ${selected.name}` : 'No route selected'}</strong><span>ILLUSTRATIVE SAMPLE · NOT VALIDATED</span></div><div className="re-map-legend"><b>Map legend</b><span><i className="re-legend-candidate"/>Candidate corridor</span><span><i className="re-legend-stop"/>Candidate stop cluster</span>{overlay&&<span><i className="re-legend-overlay"/>Illustrative network overlay</span>}</div><MobilityMapControls onZoomIn={()=>mapRef.current?.zoomTo((mapRef.current?.getZoom() ?? 10)+1,{duration:250})} onZoomOut={()=>mapRef.current?.zoomTo((mapRef.current?.getZoom() ?? 10)-1,{duration:250})} onReset={()=>selected&&mapRef.current?.flyTo({center:selected.coordinates[Math.floor(selected.coordinates.length/2)],zoom:12.5,duration:400})} onToggle={()=>setCorridorsVisible(visible=>!visible)} togglePressed={corridorsVisible} toggleLabel="Toggle candidate corridors and stops" /></div>
      <aside className="re-list"><div className="re-list-heading"><div><span className="re-kicker">API CANDIDATES</span><h2>Discovered corridors</h2></div><span className="re-count">{visibleRoutes.length}</span></div><label className="re-search"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search route ID or corridor" aria-label="Search route ID or corridor"/></label><div className="re-cards">{visibleRoutes.map(route=><RouteCard key={route.id} route={route} period={period} active={route.id===selected?.id} onClick={()=>setSelectedId(route.id)}/>)}{!visibleRoutes.length&&<div className="re-empty" role={apiStatus==='error'?'alert':'status'}><strong>{apiStatus==='loading'?'Loading API routes':apiStatus==='error'?'API route request failed':apiStatus==='empty'?'No API routes found':'No routes match'}</strong><span>{apiStatus==='error'?apiError || 'Network aggregate request failed':'Adjust the area, vehicle type or search.'}</span></div>}</div></aside>
    </section>
    {selected&&<Details route={selected} period={period}/>}
  </div>
}

function RouteCard({route,period,active,onClick}:{route:CandidateRoute;period:'7D'|'30D';active:boolean;onClick:()=>void}) { const trips=period==='7D'?Math.round(route.trips*0.24):route.trips; return <button className={`re-route-card ${active?'active':''}`} onClick={onClick} aria-pressed={active}><span className="re-card-top"><span className="re-route-id" style={{color:route.color}}>{route.id}</span><span className="re-trip-count">{trips.toLocaleString()} {period === '7D' ? 'illustrative 7D estimate' : 'sample trips'}</span></span><strong>{route.name}</strong><span className="re-card-meta">{route.stopCount} candidate stop clusters · {route.vehicles.map(vehicleTypeLabel).join(' / ')}</span></button> }

function Details({route,period}:{route:CandidateRoute;period:'7D'|'30D'}) { const multiplier=period==='7D'?0.24:1; return <section className="re-details"><div className="re-detail-head"><div><span className="re-kicker">SELECTED CANDIDATE</span><h2><span>{route.id}</span> {route.name}</h2></div><span className="re-warning">Automatically Discovered Candidate Route — Not Officially Validated</span></div><div className="re-stats"><div><span>Illustrative length</span><strong>{route.lengthKm.toFixed(1)} km</strong></div><div><span>{period === '7D' ? 'Illustrative 7D estimate · not observed weekly data' : 'Sample trips · 30D snapshot'}</span><strong>{Math.round(route.trips*multiplier).toLocaleString()}</strong></div><div><span>Vehicle types</span><strong>{route.vehicles.map(vehicleTypeLabel).join(' / ')}</strong></div><div><span>Candidate stop clusters</span><strong>{route.stopCount}</strong></div></div>{period === '7D' && <p className="re-stops">Weekly estimate is an illustrative 24% scaling of the undated 30D fixture snapshot; no independent weekly route dataset is available.</p>}<div className="re-stops"><h3>Sequential candidate stop clusters</h3><div className="re-stop-track">{route.stops.map((stop,index)=><div className="re-stop" key={stop.name}><span className="re-stop-number">{String(index+1).padStart(2,'0')}</span><span className="re-stop-dot"/><span className="re-stop-name">{stop.name}</span><span className="re-stop-distance">{stop.distance}</span></div>)}</div><p>Illustrative stop names and distances; candidate clusters are synthetic and unvalidated.</p></div></section> }
