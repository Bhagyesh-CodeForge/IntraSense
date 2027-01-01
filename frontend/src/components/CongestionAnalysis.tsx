import { useEffect, useMemo, useState } from 'react'
import { fetchNetworkAggregate, type NetworkCongestion } from '../data/networkApi'
import './CongestionAnalysis.css'

export default function CongestionAnalysis() {
  const [rows,setRows]=useState<NetworkCongestion[]>([])
  const [status,setStatus]=useState<'loading'|'ready'|'empty'|'error'>('loading')
  const [error,setError]=useState('')
  useEffect(() => {
    const api=(import.meta.env.VITE_API_BASE_URL as string|undefined)?.trim().replace(/\/$/,'')
    const key=(import.meta.env.VITE_DEMO_API_KEY as string|undefined)?.trim()
    if(!api||!key){queueMicrotask(()=>{setStatus('error');setError(!api?'VITE_API_BASE_URL is missing':'VITE_DEMO_API_KEY is missing')});return}
    void fetchNetworkAggregate(api,key).then(data=>{const value=data.congestion_segments??[];setRows(value);setStatus(value.length?'ready':'empty')}).catch(reason=>{setStatus('error');setError(reason instanceof Error?reason.message:'Network aggregate request failed')})
  },[])
  const sorted=useMemo(()=>rows.slice().sort((a,b)=>(a.speed_ratio??1)-(b.speed_ratio??1)),[rows])
  const avgSpeed=rows.length?rows.reduce((s,r)=>s+(r.mean_speed_kmh??0),0)/rows.length:null
  const avgRatio=rows.length?rows.reduce((s,r)=>s+(r.speed_ratio??0),0)/rows.length:null
  return <div className="congestion-analysis">
    <section className="ca-heading"><div><div className="ca-title-row"><h1>Congestion Analysis</h1><span className="ca-badge"><i/>API DATA</span></div><p>Persisted congestion segments returned by the network aggregate API.</p></div></section>
    {status==='error'&&<div className="ca-card ca-empty" role="alert"><strong>API congestion unavailable</strong>{error}</div>}
    {status==='empty'&&<div className="ca-card ca-empty"><strong>No congestion segments returned by the API</strong></div>}
    {status==='loading'&&<div className="ca-card ca-empty">Loading API congestion segments…</div>}
    {status==='ready'&&<>
      <section className="ca-kpis"><Kpi label="SEGMENTS" value={String(rows.length)} detail="congestion_segments rows"/><Kpi label="LOW SPEED RATIO" value={String(rows.filter(r=>r.congestion_level==='low').length)} detail="congestion_level = low"/><Kpi label="AVERAGE SPEED" value={avgSpeed===null?'—':`${avgSpeed.toFixed(1)} km/h`} detail="mean_speed_kmh"/><Kpi label="AVERAGE RATIO" value={avgRatio===null?'—':avgRatio.toFixed(2)} detail="speed_ratio"/></section>
      <section className="ca-card ca-table-panel"><div className="ca-table-heading"><div><h2>API Congestion Segments</h2><p>Sorted by speed_ratio ascending</p></div><span>{rows.length} rows</span></div><div className="ca-table-scroll"><table><thead><tr><th>Road segment</th><th>Lat</th><th>Lon</th><th>Mean speed</th><th>Free-flow</th><th>Ratio</th><th>Level</th><th>Ping count</th></tr></thead><tbody>{sorted.map((row,index)=><tr key={`${row.road_segment_id ?? index}-${index}`}><td>{row.road_segment_id ?? '—'}</td><td>{row.lat?.toFixed(6) ?? '—'}</td><td>{row.lon?.toFixed(6) ?? '—'}</td><td>{row.mean_speed_kmh?.toFixed(1) ?? '—'} km/h</td><td>{row.free_flow_speed_kmh?.toFixed(1) ?? '—'} km/h</td><td>{row.speed_ratio?.toFixed(2) ?? '—'}</td><td>{row.congestion_level ?? '—'}</td><td>{row.ping_count?.toLocaleString() ?? '—'}</td></tr>)}</tbody></table></div></section>
    </>}
  </div>
}
function Kpi({label,value,detail}:{label:string;value:string;detail:string}) { return <article className="ca-card ca-kpi"><div className="ca-kpi-head"><span>{label}</span></div><strong>{value}</strong><small>{detail}</small></article> }
