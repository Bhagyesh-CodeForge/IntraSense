import { useEffect, useMemo, useRef, useState } from 'react'
import { AttributionControl, Map as MapLibreMap, Popup, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Search } from 'lucide-react'
import 'maplibre-gl/dist/maplibre-gl.css'
import './StopExplorer.css'
import { fetchNetworkAggregate, type NetworkStop } from '../data/networkApi'

setWorkerUrl(workerUrl)

function geoJson(stops: NetworkStop[]) {
  return { type: 'FeatureCollection' as const, features: stops.flatMap((stop, index) => {
    if (typeof stop.lat !== 'number' || typeof stop.lon !== 'number') return []
    return [{ type: 'Feature' as const, properties: { id: stop.stop_candidate_id ?? `STOP-${index}` }, geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] as [number, number] } }]
  }) }
}

export default function StopExplorer() {
  const [stops, setStops] = useState<NetworkStop[]>([])
  const [status, setStatus] = useState<'loading'|'ready'|'empty'|'error'>('loading')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [mapReady, setMapReady] = useState(false)
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const stopsRef = useRef<NetworkStop[]>([])

  useEffect(() => {
    const api = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, "")
    const key = (import.meta.env.VITE_DEMO_API_KEY as string | undefined)?.trim()
    if (!api || !key) { queueMicrotask(() => { setStatus('error'); setError(!api ? 'VITE_API_BASE_URL is missing' : 'VITE_DEMO_API_KEY is missing') }); return }
    void fetchNetworkAggregate(api, key).then(data => {
      const rows = data.stops ?? []
      setStops(rows)
      setStatus(rows.length ? 'ready' : 'empty')
      if (rows[0]?.stop_candidate_id) setSelectedId(rows[0].stop_candidate_id)
    }).catch(reason => { setStatus('error'); setError(reason instanceof Error ? reason.message : 'Network aggregate request failed') })
  }, [])

  const filtered = useMemo(() => stops.filter(stop => `${stop.stop_candidate_id ?? ''} ${stop.lat ?? ''} ${stop.lon ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b) => (a.stop_candidate_id ?? '').localeCompare(b.stop_candidate_id ?? '')), [stops, query])
  const selected = filtered.find(stop => stop.stop_candidate_id === selectedId) ?? filtered[0]

  useEffect(() => {
    stopsRef.current = stops
  }, [stops])

  useEffect(() => {
    if (!mapNode.current) return
    const map = new MapLibreMap({ container: mapNode.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [73.8567,18.5204], zoom: 10.4, attributionControl:false })
    mapRef.current = map
    map.addControl(new AttributionControl({compact:true}), 'bottom-right')
    map.on('load', () => {
      map.addSource('api-stops', {type:'geojson', data:geoJson(stopsRef.current)})
      map.addLayer({id:'api-stop-points', type:'circle', source:'api-stops', paint:{'circle-radius':7,'circle-color':'#5550d9','circle-stroke-color':'#fff','circle-stroke-width':2}})
      map.on('click','api-stop-points', event => {
        const id = event.features?.[0]?.properties?.id
        if (typeof id !== 'string') return
        setSelectedId(id)
        popupRef.current?.remove()
        popupRef.current = new Popup({closeButton:true}).setLngLat(event.lngLat).setText(id).addTo(map)
      })
      setMapReady(true)
    })
    return () => { popupRef.current?.remove(); map.remove(); mapRef.current=null }
  }, [])

  useEffect(() => {
    if (!mapReady) return
    const source = mapRef.current?.getSource('api-stops') as GeoJSONSource | undefined
    source?.setData(geoJson(filtered))
  }, [filtered, mapReady])

  return <div className="stop-explorer space-y-4">
    <section className="se-heading"><div><div className="se-title-row"><h1>Stop Explorer</h1><span className="se-badge"><i />API DATA</span></div><p>Persisted stop candidates returned by the network aggregate API.</p></div></section>
    {status==='error' && <div className="se-empty" role="alert"><strong>API stops unavailable</strong>{error}</div>}
    {status==='empty' && <div className="se-empty"><strong>No stops returned by the API</strong></div>}
    {status==='loading' && <div className="se-empty">Loading API stops…</div>}
    {status==='ready' && <section className="se-toolbar"><label className="se-search"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search stop ID or coordinates" aria-label="Search stop ID or coordinates"/></label></section>}
    {status==='ready' && <section className="se-kpis"><Kpi label="API STOP CANDIDATES" value={filtered.length.toLocaleString()} note="stop_candidate_id rows"/><Kpi label="TOTAL EVENT COUNT" value={filtered.reduce((sum,s)=>sum+(s.event_count ?? 0),0).toLocaleString()} note="event_count"/><Kpi label="MEDIAN DWELL" value={filtered.length ? `${Math.round(filtered.reduce((sum,s)=>sum+(s.median_dwell_seconds ?? 0),0)/filtered.length)} sec` : '—'} note="median_dwell_seconds average"/></section>}
    <section className="se-main-grid">
      <div className="se-card se-map-card"><div ref={mapNode} className="se-map" role="application" aria-label="API stop map"/><div className="se-map-hud"><strong>{selected?.stop_candidate_id ?? 'No stop selected'}</strong><span>API STOP CANDIDATE</span></div></div>
      <aside className="se-card se-detail">{status==='ready' && selected ? <><span className="se-eyebrow">SELECTED API STOP</span><h2>{selected.stop_candidate_id ?? 'Unnamed stop'}</h2><div className="se-detail-grid"><Metric label="Latitude" value={selected.lat?.toFixed(6) ?? '—'}/><Metric label="Longitude" value={selected.lon?.toFixed(6) ?? '—'}/><Metric label="Event count" value={selected.event_count?.toLocaleString() ?? '—'}/><Metric label="Median dwell" value={selected.median_dwell_seconds === undefined ? '—' : `${selected.median_dwell_seconds} sec`}/></div></> : <div className="se-empty"><strong>{status==='loading'?'Loading API stops':status==='error'?error:'No stops returned'}</strong></div>}</aside>
    </section>
    {status==='ready' && <section className="se-card overflow-hidden"><table className="se-table"><thead><tr><th>Stop ID</th><th>Latitude</th><th>Longitude</th><th>Event count</th><th>Median dwell</th></tr></thead><tbody>{filtered.map((stop,index)=><tr key={stop.stop_candidate_id ?? index} onClick={()=>setSelectedId(stop.stop_candidate_id ?? '')}><td>{stop.stop_candidate_id ?? '—'}</td><td>{stop.lat?.toFixed(6) ?? '—'}</td><td>{stop.lon?.toFixed(6) ?? '—'}</td><td>{stop.event_count?.toLocaleString() ?? '—'}</td><td>{stop.median_dwell_seconds === undefined ? '—' : `${stop.median_dwell_seconds} sec`}</td></tr>)}</tbody></table></section>}
  </div>
}

function Kpi({label,value,note}:{label:string;value:string;note:string}) { return <article className="se-card se-kpi"><div className="se-kpi-label">{label}</div><div className="se-kpi-value">{value}</div><div className="se-kpi-note">{note}</div></article> }
function Metric({label,value}:{label:string;value:string}) { return <div className="se-detail-metric"><span>{label}</span><strong>{value}</strong></div> }
