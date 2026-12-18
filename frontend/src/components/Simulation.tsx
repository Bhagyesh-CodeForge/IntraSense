import { useEffect, useMemo, useRef, useState } from 'react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import './Simulation.css'
import { calculateCoverage, proposedLocations, simulationLayers } from '../data/simulationDemo'
import { syntheticGapCells } from '../data/transitGapDemo'
import MobilityMapControls from './MobilityMapControls'

setWorkerUrl(workerUrl)
type SavedScenario = { name: string; location: string; radius: number; newlyCovered: number }
const simulationLayerIds = ['sim-baseline-buffer', 'sim-proposed-buffer', 'sim-cell-points', 'sim-proposed-marker']

function applySimulationLayers(map: MapLibreMap, data: ReturnType<typeof simulationLayers>, visible: boolean) {
  const cells = map.getSource('sim-cells') as GeoJSONSource | undefined
  const buffers = map.getSource('sim-buffers') as GeoJSONSource | undefined
  const proposed = map.getSource('sim-proposed') as GeoJSONSource | undefined
  cells?.setData(data.cells)
  buffers?.setData(data.buffers)
  proposed?.setData(data.proposed)
  for (const layer of simulationLayerIds) if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', visible ? 'visible' : 'none')
}

export default function Simulation() {
  const [name, setName] = useState('Feeder stop coverage scenario')
  const [locationId, setLocationId] = useState(proposedLocations[0].id)
  const [radius, setRadius] = useState(500)
  const [ran, setRan] = useState(false)
  const [showLayers, setShowLayers] = useState(true)
  const [history, setHistory] = useState<SavedScenario[]>([])
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const location = proposedLocations.find(item => item.id === locationId) ?? proposedLocations[0]
  const result = useMemo(() => calculateCoverage(location.center, radius), [location, radius])
  const layerData = useMemo(() => simulationLayers(location.center, radius, result), [location, radius, result])
  const layerDataRef = useRef(layerData)
  const showLayersRef = useRef(showLayers)

  useEffect(() => {
    layerDataRef.current = layerData
    showLayersRef.current = showLayers
  }, [layerData, showLayers])

  useEffect(() => {
    if (!mapNode.current) return
    const map = new MapLibreMap({ container: mapNode.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [73.8567, 18.5204], zoom: 9.8, attributionControl: false })
    mapRef.current = map
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    const onLoad = () => {
      const emptyData = { type: 'FeatureCollection' as const, features: [] }
      map.addSource('sim-cells', { type: 'geojson', data: emptyData }); map.addSource('sim-buffers', { type: 'geojson', data: emptyData }); map.addSource('sim-proposed', { type: 'geojson', data: emptyData })
      map.addLayer({ id: 'sim-baseline-buffer', type: 'fill', source: 'sim-buffers', filter: ['==', ['get', 'kind'], 'baseline'], paint: { 'fill-color': '#4b41e1', 'fill-opacity': 0.08 } })
      map.addLayer({ id: 'sim-proposed-buffer', type: 'fill', source: 'sim-buffers', filter: ['==', ['get', 'kind'], 'proposed'], paint: { 'fill-color': '#008378', 'fill-opacity': 0.14 } })
      map.addLayer({ id: 'sim-cell-points', type: 'circle', source: 'sim-cells', paint: { 'circle-radius': ['case', ['get', 'newlyCovered'], 8, 6], 'circle-color': ['case', ['get', 'newlyCovered'], '#008378', ['get', 'baseline'], '#4b41e1', '#df6257'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      map.addLayer({ id: 'sim-proposed-marker', type: 'circle', source: 'sim-proposed', paint: { 'circle-radius': 9, 'circle-color': '#00685f', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } })
      applySimulationLayers(map, layerDataRef.current, showLayersRef.current)
      map.resize()
    }
    map.on('load', onLoad); const observer = new ResizeObserver(() => map.resize()); observer.observe(mapNode.current)
    return () => { observer.disconnect(); map.off('load', onLoad); map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map?.getSource('sim-cells')) return
    applySimulationLayers(map, layerData, showLayers)
  }, [layerData, showLayers])

  const runSimulation = () => { setRan(true); setHistory(items => [{ name, location: location.name, radius, newlyCovered: result.newlyCovered.length }, ...items].slice(0, 6)) }
  const reset = () => { setName('Feeder stop coverage scenario'); setLocationId(proposedLocations[0].id); setRadius(500); setRan(false) }
  const recenter = () => { const bounds = syntheticGapCells.reduce((value, cell) => value.extend(cell.center), new LngLatBounds()); mapRef.current?.fitBounds(bounds, { padding: 55, maxZoom: 10.5, duration: 400 }) }
  return <div className="simulation space-y-4">
    <header><div className="flex flex-wrap items-center gap-3"><h1 className="font-display text-2xl font-semibold">Simulation</h1><span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-mono text-[10px] font-semibold text-indigo-800">Synthetic Demo Simulation</span></div><p className="mt-1 text-sm text-slate-600">Explore a hypothetical feeder stop’s spatial coverage against synthetic dwell-proxy activity cells.</p></header>
    <section className="sim-card grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-5"><label className="text-[10px] font-bold uppercase text-slate-500">Scenario Name<input className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-xs font-medium normal-case text-slate-800" value={name} onChange={e => setName(e.target.value)} /></label><label className="text-[10px] font-bold uppercase text-slate-500">Illustrative Area<select className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs normal-case text-slate-800" value={locationId} onChange={e => setLocationId(e.target.value)}>{proposedLocations.map(item => <option key={item.id} value={item.id}>{item.area} · {item.name}</option>)}</select></label><label className="text-[10px] font-bold uppercase text-slate-500">Proposed Stop Location<span className="mt-1 flex h-9 items-center rounded-lg border border-slate-200 px-2 text-xs font-medium normal-case text-slate-800">{location.name}</span></label><label className="text-[10px] font-bold uppercase text-slate-500">Coverage Radius · {radius} m<input className="mt-3 w-full accent-teal-700" type="range" min="300" max="800" step="50" value={radius} onChange={e => setRadius(Number(e.target.value))} /></label><div className="flex items-end gap-2"><button type="button" onClick={reset} className="h-9 flex-1 rounded-lg border border-slate-200 px-2 text-xs font-semibold">Reset Scenario</button><button type="button" onClick={runSimulation} className="h-9 flex-1 rounded-lg bg-teal-800 px-2 text-xs font-semibold text-white">Run Simulation</button></div></section>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Kpi label="Baseline Covered Cells" value={result.baselineCovered.length} note="Within selected radius of illustrative points"/><Kpi label="Simulated Covered Cells" value={result.simulatedCovered.length} note="Baseline plus proposed stop"/><Kpi label="Newly Covered Cells" value={result.newlyCovered.length} note="Not previously within baseline radius"/><Kpi label="Remaining Candidate Gaps" value={result.remainingGaps.length} note="Synthetic cells outside all selected buffers"/></section>
    <section className="grid gap-4 xl:grid-cols-12"><article className="sim-card overflow-hidden xl:col-span-8"><div className="flex justify-between border-b border-slate-100 px-4 py-3"><h2 className="font-display text-sm font-semibold">Pune Coverage Scenario Map</h2><span className="font-mono text-[10px] text-slate-500">OpenFreeMap Liberty</span></div><div className="sim-map-wrap"><div ref={mapNode} className="sim-map" role="application" aria-label="Interactive Pune map showing synthetic activity and hypothetical stop coverage"/><div className="sim-map-controls"><MobilityMapControls onZoomIn={() => mapRef.current?.zoomIn({ duration: 220 })} onZoomOut={() => mapRef.current?.zoomOut({ duration: 220 })} onReset={recenter} onToggle={() => setShowLayers(value => !value)} togglePressed={showLayers} toggleLabel="Toggle simulation overlays"/></div><div className="sim-legend"><strong>Illustrative layers</strong><span><i style={{background:'#4b41e1'}}/>Baseline coverage points</span><span><i style={{background:'#df6257'}}/>Remaining activity cell</span><span><i style={{background:'#008378'}}/>Newly covered activity cell</span><span>Proposed stop radius: {radius} m</span></div></div></article><aside className="sim-card space-y-4 p-4 xl:col-span-4"><div><span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">BASELINE VS SIMULATED</span><h2 className="mt-1 font-display text-base font-semibold">Coverage Comparison</h2></div><Compare label="Baseline covered cells" count={result.baselineCovered.length} max={syntheticGapCells.length} color="#4b41e1"/><Compare label="After proposed stop" count={result.simulatedCovered.length} max={syntheticGapCells.length} color="#008378"/><p className="text-[10px] leading-5 text-slate-500">{ran ? `Scenario run: ${name}.` : 'Preview updates with configuration; run to add this scenario to session history.'} Coverage counts are cells, not passengers.</p><div className="rounded-lg bg-slate-50 p-3"><h3 className="text-[10px] font-bold uppercase text-slate-500">Scenario Insights · Illustrative</h3><p className="mt-2 text-xs leading-5 text-slate-700">The proposed location would bring {result.newlyCovered.length} previously uncovered synthetic activity cells within {radius} m. {result.remainingGaps.length} cells remain outside coverage.</p></div></aside></section>
    <section className="grid gap-4 lg:grid-cols-2"><article className="sim-card p-4"><h2 className="font-display text-sm font-semibold">Scenario History</h2>{history.length ? <ul className="mt-3 space-y-2">{history.map((item,index)=><li key={`${item.name}-${index}`} className="flex justify-between gap-3 rounded-lg bg-slate-50 p-2 text-xs"><span><strong>{item.name}</strong><br/><span className="text-slate-500">{item.location} · {item.radius} m · session only</span></span><span className="font-mono">+{item.newlyCovered} cells</span></li>)}</ul> : <p className="mt-2 text-xs text-slate-500">No scenarios run in this session.</p>}</article><article className="sim-card p-4"><h2 className="font-display text-sm font-semibold">Assumptions &amp; Provenance</h2><p className="mt-2 text-[10px] leading-5 text-slate-600">Synthetic activity cells and illustrative baseline coverage points are used. Distances are calculated with Haversine from activity-cell centres. Proposed stops are hypothetical; dwell-proxy activity is not passenger demand or boarding data. Results are spatial estimates, not validated operational forecasts or guaranteed real-world improvements. Session history is not backend-persisted.</p></article></section>
  </div>
}

function Kpi({label,value,note}:{label:string;value:number;note:string}){return <article className="sim-card p-4"><div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</div><div className="mt-2 font-display text-2xl font-semibold">{value}</div><p className="mt-1 text-[10px] text-slate-500">{note}</p></article>}
function Compare({label,count,max,color}:{label:string;count:number;max:number;color:string}){return <div><div className="flex justify-between text-xs"><span>{label}</span><strong>{count} / {max}</strong></div><div className="mt-2 h-2 overflow-hidden rounded bg-slate-100"><i className="block h-full rounded" style={{width:`${max?count/max*100:0}%`,backgroundColor:color}}/></div></div>}
