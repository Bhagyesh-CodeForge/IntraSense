import { useMemo, useState } from 'react'
import { BusFront, Clock3, Info } from 'lucide-react'
import { commuterRoutes, type CommuterRoute } from '../../data/commuter'
import { commuterDemand } from '../../data/commuterDemand'

function timeLabel(hour: number) {
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const value = hour % 12 || 12
  return `${value}:00 ${suffix}`
}
function rangeLabel(start: number, end: number) {
  const compact = (hour: number) => `${hour % 12 || 12}:00 ${hour >= 12 ? 'PM' : 'AM'}`
  return `${compact(start)} – ${compact(end)}`
}
function demandLabel(load: number) { return load >= 75 ? 'High (Peak)' : load < 40 ? 'Low' : 'Moderate' }

export default function BestTimeToTravel() {
  const [routeId, setRouteId] = useState<CommuterRoute['id']>('A')
  const [selectedIndex, setSelectedIndex] = useState(5)
  const route = commuterRoutes.find((item) => item.id === routeId) ?? commuterRoutes[0]
  const profile = commuterDemand[routeId].hourly
  const bestWindow = useMemo(() => {
    let bestIndex = 0
    let bestMean = Number.POSITIVE_INFINITY
    for (let index = 0; index < profile.length - 1; index += 1) {
      const mean = (profile[index].load + profile[index + 1].load) / 2
      if (mean < bestMean) { bestMean = mean; bestIndex = index }
    }
    return { start: profile[bestIndex].hour, end: profile[bestIndex].hour + 2, mean: Math.round(bestMean), index: bestIndex }
  }, [profile])
  const selected = profile[selectedIndex]
  const morningMean = Math.round((profile[2].load + profile[3].load + profile[4].load) / 3)
  const eveningMean = Math.round((profile[11].load + profile[12].load + profile[13].load) / 3)

  return <main className="commuter-page best-time-page">
    <div className="page-heading"><div><span className="page-eyebrow">CORRIDOR ANALYSIS</span><h1>Best Time to Travel</h1><p>Compare illustrative demand patterns and find a less-crowded window.</p></div><span className="synthetic-tag"><i/>Illustrative Synthetic Demand</span></div>
    <section className="best-route-select"><BusFront size={20}/><label className="sr-only" htmlFor="best-route">Select route or corridor</label><select id="best-route" value={routeId} onChange={(event) => { setRouteId(event.target.value as CommuterRoute['id']); setSelectedIndex(5) }}>{commuterRoutes.map((item) => <option key={item.id} value={item.id}>Route {item.id}: {item.corridor}</option>)}</select></section>
    <section className="recommendation-card"><div className="recommendation-top"><span><Clock3 size={17}/> OPTIMAL TRAVEL WINDOW</span><b>Lower estimated demand</b></div><h2>Suggested less-crowded window:<strong>{rangeLabel(bestWindow.start, bestWindow.end)}</strong></h2><p>The illustrative demand profile indicates lower estimated activity during this period. Sample demand index: {bestWindow.mean}/100 for Route {route.id}.</p></section>
    <section className="demand-chart-card"><div className="chart-header"><div><h2>Hourly Demand Profile</h2><p>Illustrative index · 6:00 AM–10:00 PM</p></div><div className="chart-legend"><span className="legend-best">Best window</span><span className="legend-high">Higher demand</span></div></div>
      <div className="demand-chart" role="group" aria-label={`Illustrative hourly demand for Route ${route.id}`}>{profile.map((item, index) => { const inBest = index === bestWindow.index || index === bestWindow.index + 1; const status = demandLabel(item.load); return <button key={item.hour} className={`demand-bar ${inBest ? 'best' : item.load >= 75 ? 'peak' : ''} ${selectedIndex === index ? 'chosen' : ''}`} style={{ '--bar-height': `${item.load}%` } as React.CSSProperties} onClick={() => setSelectedIndex(index)} aria-label={`${timeLabel(item.hour)}: ${item.load} out of 100 illustrative demand, ${status}`} aria-pressed={selectedIndex === index}><span className="bar-value">{item.load}</span><i/></button> })}</div>
      <div className="chart-axis" aria-hidden="true">{[6,8,10,12,14,16,18,20,22].map((hour) => <span key={hour}>{hour % 12 || 12}{hour < 12 ? 'A' : 'P'}</span>)}</div>
      <div className="chart-readout"><span><b>{timeLabel(selected.hour)}</b> · {selected.load}/100 estimated index</span><strong className={selected.load >= 75 ? 'high' : selected.load < 40 ? 'low' : ''}>{demandLabel(selected.load)}</strong></div>
    </section>
    <section className="demand-summary"><h2>ESTIMATED DEMAND INDICATORS · ROUTE {route.id}</h2><div className="demand-summary-grid"><article><span>Morning peak</span><b>8–10 AM</b><em className={morningMean >= 75 ? 'high' : ''}>{demandLabel(morningMean)} · {morningMean}/100</em></article><article className="summary-best"><span>Lowest two-hour window</span><b>{rangeLabel(bestWindow.start, bestWindow.end)}</b><em>Lower · Best</em></article><article><span>Evening period</span><b>5–8 PM</b><em className={eveningMean >= 75 ? 'high' : ''}>{demandLabel(eveningMean)} · {eveningMean}/100</em></article></div></section>
    <p className="synthetic-footnote"><Info size={15}/>Route-specific demand values are synthetic demonstration data, not measured ridership or verified live conditions.</p>
  </main>
}
