import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, BusFront, Check, ChevronRight, CircleHelp, Clock3, LocateFixed, MapPin, Navigation, Search, X, TriangleAlert } from 'lucide-react'
import { commuterRoutes, commuterVehicleTypes, commuterVehicles, type CommuterRoute } from '../../data/commuter'
import CommuterMap from './CommuterMap'
import ReportIssue from './ReportIssue'
import BestTimeToTravel from './BestTimeToTravel'
import './commuter.css'

type Screen = 'explore' | 'routes' | 'report' | 'best-time'
const path = () => window.location.pathname.replace(/\/$/, '')
const screenFromPath = (): Screen => path() === '/commuter/routes' ? 'routes' : path() === '/commuter/report' ? 'report' : path() === '/commuter/best-time' ? 'best-time' : 'explore'
function useRouteState() {
  const [screen, setScreen] = useState<Screen>(screenFromPath)
  const [routeId, setRouteId] = useState<CommuterRoute['id'] | null>(() => new URLSearchParams(window.location.search).get('route') as CommuterRoute['id'] | null)
  useEffect(() => {
    const sync = () => {
      setScreen(screenFromPath())
      const id = new URLSearchParams(window.location.search).get('route')
      setRouteId(commuterRoutes.some((item) => item.id === id) ? id as CommuterRoute['id'] : null)
    }
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])
  const navigate = (next: Screen, id = routeId) => {
    setScreen(next); setRouteId(id)
    const base = next === 'routes' ? '/commuter/routes' : next === 'report' ? '/commuter/report' : next === 'best-time' ? '/commuter/best-time' : '/commuter'
    const url = `${base}${id && (next === 'routes' || next === 'explore') ? `?route=${id}` : ''}`
    window.history.pushState({}, '', url)
  }
  return { screen, route: commuterRoutes.find((r) => r.id === routeId) ?? null, navigate }
}

function BottomNav({ screen, onNavigate }: { screen: Screen; onNavigate: (screen: Screen) => void }) {
  return <nav className="commuter-bottom-nav" aria-label="Commuter navigation">
    <button className={screen === 'explore' ? 'active' : ''} onClick={() => onNavigate('explore')} aria-current={screen === 'explore' ? 'page' : undefined}><Navigation size={21}/><span>Explore Nearby</span></button>
    <button className={screen === 'routes' ? 'active' : ''} onClick={() => onNavigate('routes')} aria-current={screen === 'routes' ? 'page' : undefined}><BusFront size={21}/><span>Routes &amp; Stops</span></button>
    <button className={screen === 'report' ? 'active' : ''} onClick={() => onNavigate('report')} aria-current={screen === 'report' ? 'page' : undefined}><TriangleAlert size={20}/><span>Report Issue</span></button>
    <button className={screen === 'best-time' ? 'active' : ''} onClick={() => onNavigate('best-time')} aria-current={screen === 'best-time' ? 'page' : undefined}><Clock3 size={20}/><span>Best Time</span></button>
  </nav>
}

function Header({ onLocate }: { onLocate: () => void }) {
  return <header className="commuter-header"><button className="icon-button" aria-label="Center map on your location" onClick={onLocate}><LocateFixed size={20}/></button><div className="commuter-brand"><strong>INTRASENSE</strong><span>Pimpri, Pune · PCMC Corridor</span></div><button className="icon-button" aria-label="Help"><CircleHelp size={20}/></button></header>
}

export default function CommuterInterface() {
  const { screen, route, navigate } = useRouteState()
  const [query, setQuery] = useState('')
  const [destination, setDestination] = useState('')
  const [filter, setFilter] = useState('all')
  const [viewMode, setViewMode] = useState<'all'|'routes'|'vehicles'>('all')
  const [category, setCategory] = useState('all')
  const [sheetExpanded, setSheetExpanded] = useState(true)
  const [vehicleId, setVehicleId] = useState<string | null>(null)
  const vehicle = commuterVehicles.find((v) => v.id === vehicleId)
  const routes = useMemo(() => commuterRoutes.filter((r) => {
    const text = `${r.id} ${r.corridor} ${r.vehicleType} ${r.stops.map((s) => s.name).join(' ')}`.toLowerCase()
    return text.includes(query.toLowerCase()) && (filter === 'all' || filter === 'active' ? filter !== 'active' || r.active : r.vehicleType.toLowerCase() === filter)
  }), [filter, query])
  const nearbyRoutes = useMemo(() => {
    const search = destination.trim().toLowerCase()
    return commuterRoutes.filter((r) => (!search || `${r.corridor} ${r.stops.map((s) => s.name).join(' ')}`.toLowerCase().includes(search)) && (category === 'all' || commuterVehicles.some((v) => v.routeId === r.id && v.type.toLowerCase() === category)))
  }, [category, destination])
  const visibleVehicles = commuterVehicles.filter((v) => (category === 'all' || v.type.toLowerCase() === category) && (viewMode === 'vehicles' || viewMode === 'all'))
  const onLocate = () => window.dispatchEvent(new CustomEvent('commuter-locate'))
  return <div className={`commuter-app ${screen === 'explore' ? 'explore-screen' : screen === 'routes' ? 'routes-screen' : `${screen}-screen`}`}>
    <Header onLocate={onLocate}/>
    {screen === 'explore' ? <main className="explore-main">
      <CommuterMap selectedRoute={route} selectedVehicle={vehicleId} visibleRouteIds={(viewMode === 'vehicles' ? [] : route ? [route.id] : nearbyRoutes.map((item) => item.id))} visibleVehicleIds={visibleVehicles.map((item) => item.id)} viewMode={viewMode} onVehicleSelect={(id) => { setVehicleId(id); navigate('explore', null) }}/>
      <div className="explore-overlay">
        <section className="journey-search"><div className="journey-search-heading"><strong>Where do you want to go?</strong><span>PCMC Zone</span></div><label className="journey-field origin"><i/> <input aria-label="Origin" value="Current Location: Pimpri" readOnly/></label><label className="journey-field"><Search size={15}/><input aria-label="Destination" placeholder="Enter destination..." value={destination} onChange={(e) => setDestination(e.target.value)}/>{destination && <button aria-label="Clear destination" onClick={() => setDestination('')}><X size={14}/></button>}</label><div className="journey-hint">Destination searches illustrative corridor stops only.</div></section>
        <div className="map-modes" aria-label="Map view">{([['all','All'],['routes','Available Routes'],['vehicles','Nearby Vehicles']] as const).map(([id,label]) => <button key={id} aria-pressed={viewMode === id} className={viewMode === id ? 'selected' : ''} onClick={() => { setViewMode(id); setVehicleId(null) }}>{label}</button>)}</div>
        <div className="vehicle-categories" aria-label="Vehicle category">{['all', ...commuterVehicleTypes.map((v) => v.toLowerCase())].map((item) => <button key={item} aria-pressed={category === item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item === 'all' ? 'All types' : commuterVehicleTypes.find((v) => v.toLowerCase() === item)}</button>)}</div>
        <div className="demo-notice">Illustrative demo data · Synthetic vehicle positions and estimates are not live.</div>
      </div>
      {vehicle && <section className="vehicle-sheet" aria-live="polite"><button className="sheet-close" aria-label="Clear selection" onClick={() => setVehicleId(null)}><X size={18}/></button><span className="eyebrow">Illustrative vehicle · {vehicle.status}</span><h2>{vehicle.type} <small>{vehicle.id}</small></h2><p>Route {vehicle.routeId} · {commuterRoutes.find((r) => r.id === vehicle.routeId)?.corridor}</p><div className="sheet-facts"><span>Est. arrival <b>{vehicle.arrival}</b></span><span>Occupancy <b>{vehicle.occupancy}</b></span></div></section>}
      <section className={`nearby-sheet ${sheetExpanded ? 'expanded' : 'collapsed'}`}>
        <button className="sheet-grabber" aria-label={sheetExpanded ? 'Collapse nearby routes' : 'Expand nearby routes'} onClick={() => setSheetExpanded((value) => !value)}><i/></button>
        <button className="nearby-sheet-title" onClick={() => setSheetExpanded((value) => !value)}><span><strong>Nearby Routes (Sample)</strong><small>{nearbyRoutes.length} sample {nearbyRoutes.length === 1 ? 'route' : 'routes'}</small></span><ChevronRight className={sheetExpanded ? 'turned' : ''} size={18}/></button>
        {sheetExpanded && <div className="nearby-route-list">{nearbyRoutes.length ? nearbyRoutes.map((item) => <div key={item.id} className={`nearby-route-card ${route?.id === item.id ? 'selected' : ''}`}><button className="nearby-route-select" onClick={() => { setVehicleId(null); navigate('explore', item.id) }}><span className="nearby-route-id">Route {item.id}</span><span className="nearby-route-copy"><strong>{item.corridor}</strong><small>{item.vehicleType} · {item.frequency} frequency</small></span><span className="nearby-route-wait">{item.wait}<small>est. wait</small></span></button>{route?.id === item.id && <button className="nearby-detail-action" onClick={() => navigate('routes', item.id)}>Stops and route details <ChevronRight size={14}/></button>}</div>) : <div className="nearby-empty">No sample routes match this destination and vehicle category.</div>}</div>}
      </section>
    </main> : screen === 'routes' ? <main className="routes-main">
      <div className="routes-toolbar"><button className="back-action" onClick={() => navigate('explore')}><ArrowLeft size={17}/> Explore nearby</button><h1>Routes &amp; Stops</h1><p>Explore illustrative local corridors and stop sequences.</p></div>
      <section className="routes-search-block"><label className="commuter-search"><Search size={18}/><input aria-label="Search routes or stops" placeholder="Search routes or stops..." value={query} onChange={(e) => setQuery(e.target.value)}/>{query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={16}/></button>}</label><div className="route-filters" role="tablist" aria-label="Route filters">{[['all','All Routes'],['active','Active'],...commuterVehicleTypes.map((type) => [type.toLowerCase(),type])].map(([id,label]) => <button role="tab" aria-selected={filter === id} className={filter === id ? 'selected' : ''} key={id} onClick={() => setFilter(id)}>{label}</button>)}</div><div className="estimate-notice">ⓘ &nbsp;Illustrative Estimates · Not Verified Live Data.</div></section>
      <div className="routes-content"><section className="route-list"><div className="section-heading"><h2>Available Routes</h2><span>{routes.length} {routes.length === 1 ? 'Corridor' : 'Corridors'}</span></div>{routes.length ? routes.map((item) => <button key={item.id} onClick={() => navigate('routes', item.id)} className={`route-card ${route?.id === item.id ? 'selected' : ''}`}><div className="route-card-top"><div><span className="route-tag">Route {item.id}</span><span className="type-tag">{item.vehicleType}</span><h3>Route {item.id} – {item.corridor}</h3></div>{route?.id === item.id ? <Check size={20}/> : <ChevronRight size={20}/>}</div><p>{item.stops.length} stops · {item.frequency} freq · {item.wait} wait {item.active ? '· Active (Sample)' : ''}</p></button>) : <div className="empty-routes"><MapPin size={22}/><strong>No matching routes</strong><span>Try another route, stop or filter.</span></div>}</section>
      {route && <section className="selected-route"><div className="selected-route-heading"><div><span className="eyebrow">Selected Corridor</span><h2>Route {route.id} – {route.corridor}</h2></div><span className="route-tag">{route.stops.length} Stops</span></div><div className="mini-map"><CommuterMap selectedRoute={route} mini/><div className="mini-map-caption"><span><MapPin size={14}/>{route.corridor}</span><span>Sample path</span></div></div><div className="route-summary"><div><span>Est. Frequency</span><strong>{route.frequency}</strong></div><div><span>Est. Wait Time</span><strong>{route.wait}</strong></div></div><div className="stop-sequence"><h3>Ordered Stop Sequence</h3><ol>{route.stops.map((item,index) => <li key={item.id} className={index === 0 || index === route.stops.length - 1 ? 'terminal' : ''}><span className="stop-dot"/><span>{index+1}. {item.name}</span>{index === 0 ? <small>Origin</small> : index === route.stops.length - 1 ? <small>Terminus</small> : null}</li>)}</ol></div><div className="estimate-footnote">Frequency and wait times are illustrative estimates derived from sample observations.</div></section>}</div>
    </main> : screen === 'report' ? <ReportIssue/> : <BestTimeToTravel/>}
    <BottomNav screen={screen} onNavigate={(next) => navigate(next, route?.id ?? null)}/>
  </div>
}
