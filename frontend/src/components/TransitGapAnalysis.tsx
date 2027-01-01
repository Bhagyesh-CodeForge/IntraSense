import { useEffect, useMemo, useState } from 'react'
import { fetchNetworkAggregate, type NetworkGap } from '../data/networkApi'
import './TransitGapAnalysis.css'

export default function TransitGapAnalysis() {
  const [rows,setRows]=useState<NetworkGap[]>([])
  const [status,setStatus]=useState<'loading'|'ready'|'empty'|'error'>('loading')
  const [error,setError]=useState('')
  useEffect(() => {
    const api=(import.meta.env.VITE_API_BASE_URL as string|undefined)?.trim().replace(/\/$/,'')
    const key=(import.meta.env.VITE_DEMO_API_KEY as string|undefined)?.trim()
    if(!api||!key){queueMicrotask(()=>{setStatus('error');setError(!api?'VITE_API_BASE_URL is missing':'VITE_DEMO_API_KEY is missing')});return}
    void fetchNetworkAggregate(api,key).then(data=>{const value=data.gap_analysis??[];setRows(value);setStatus(value.length?'ready':'empty')}).catch(reason=>{setStatus('error');setError(reason instanceof Error?reason.message:'Network aggregate request failed')})
  },[])
  const gaps=useMemo(()=>rows.filter(row=>row.gap_flag),[rows])
  const avgNearest=gaps.length?gaps.reduce((s,r)=>s+(r.nearest_formal_stop_m??0),0)/gaps.length:null
  return <div className="transit-gap space-y-4">
    <section className="tg-heading"><div><div className="tg-title-row"><h1>Transit Gap Analysis</h1><span className="tg-badge"><i/>API DATA</span></div><p>Persisted formal-stop gap analysis returned by the network aggregate API.</p></div></section>
    {status==='error'&&<div className="tg-card tg-empty" role="alert"><strong>API gap analysis unavailable</strong>{error}</div>}
    {status==='empty'&&<div className="tg-card tg-empty"><strong>No gap analysis returned by the API</strong></div>}
    {status==='loading'&&<div className="tg-card tg-empty">Loading API gap analysis…</div>}
    {status==='ready'&&<>
      <section className="tg-kpis"><Kpi label="GAP FLAGS" value={String(gaps.length)} note="gap_flag = true"/><Kpi label="API ROWS" value={String(rows.length)} note="gap_analysis rows"/><Kpi label="EVENT COUNT" value={gaps.reduce((s,r)=>s+(r.event_count??0),0).toLocaleString()} note="event_count"/><Kpi label="AVG NEAREST STOP" value={avgNearest===null?'—':`${Math.round(avgNearest)} m`} note="nearest_formal_stop_m"/></section>
      <section className="tg-card overflow-hidden"><table className="tg-table"><thead><tr><th>Lat</th><th>Lon</th><th>Grid lat</th><th>Grid lon</th><th>Gap flag</th><th>Event count</th><th>Nearest formal stop</th><th>Note</th></tr></thead><tbody>{gaps.map((row,index)=><tr key={`${row.lat ?? index}-${row.lon ?? index}`}><td>{row.lat?.toFixed(6) ?? '—'}</td><td>{row.lon?.toFixed(6) ?? '—'}</td><td>{row.grid_lat?.toFixed(6) ?? '—'}</td><td>{row.grid_lon?.toFixed(6) ?? '—'}</td><td>{row.gap_flag?'true':'false'}</td><td>{row.event_count?.toLocaleString() ?? '—'}</td><td>{row.nearest_formal_stop_m?.toFixed(0) ?? '—'} m</td><td>{row.gap_note ?? '—'}</td></tr>)}</tbody></table>{!gaps.length&&<div className="tg-empty">No gap_flag=true rows returned.</div>}</section>
    </>}
  </div>
}
function Kpi({label,value,note}:{label:string;value:string;note:string}) { return <article className="tg-card tg-kpi"><div className="tg-kpi-label">{label}</div><div className="tg-kpi-value">{value}</div><div className="tg-kpi-note">{note}</div></article> }
