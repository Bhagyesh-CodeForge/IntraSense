import { useState } from 'react'
import { AlertTriangle, CheckCircle2, CircleHelp, MapPin, Send, Users, Route, Hand, CircleDollarSign, MoreHorizontal, LocateFixed } from 'lucide-react'
import { commuterRoutes, type CommuterRoute } from '../../data/commuter'
import IssueLocationMap from './IssueLocationMap'

const issueCategories = [
  { label: 'Overcharging', icon: CircleDollarSign },
  { label: 'Overcrowding', icon: Users },
  { label: 'Unsafe Driving', icon: AlertTriangle },
  { label: 'Route Deviation', icon: Route },
  { label: 'Vehicle Not Stopping', icon: Hand },
  { label: 'Other', icon: MoreHorizontal },
] as const
const maxDescriptionLength = 400

export default function ReportIssue() {
  const [category, setCategory] = useState<string | null>(null)
  const [coordinates, setCoordinates] = useState<[number, number]>([73.7997, 18.6298])
  const [routeId, setRouteId] = useState<CommuterRoute['id'] | ''>('')
  const [description, setDescription] = useState('')
  const [adjusting, setAdjusting] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const route = commuterRoutes.find((item) => item.id === routeId)

  const submit = () => {
    if (!category) { setError('Choose an issue category to continue.'); return }
    if (category === 'Other' && !description.trim()) { setError('Add a short description when selecting Other.'); return }
    setError('')
    setSubmitted(true)
  }
  const reset = () => {
    setCategory(null); setCoordinates([73.7997, 18.6298]); setRouteId(''); setDescription(''); setAdjusting(false); setError(''); setSubmitted(false)
  }

  return <main className="commuter-page report-page">
    <div className="page-heading"><div><span className="page-eyebrow">COMMUTER SUPPORT</span><h1>Report an Issue</h1><p>Share an observed transit issue to help improve commuter visibility.</p></div><span className="prototype-tag"><CircleHelp size={14}/> Demo prototype</span></div>
    <div className="prototype-notice"><CircleHelp size={16}/><span>Prototype UI · Reports are not sent to a backend or stored permanently.</span></div>

    {submitted ? <section className="report-confirmation" aria-live="polite"><CheckCircle2 size={28}/><div><h2>Report recorded locally (Demo)</h2><p>Thank you for helping improve Pune transit visibility. This report has not been sent to a server.</p><dl><div><dt>Issue</dt><dd>{category}</dd></div><div><dt>Location</dt><dd>{coordinates[1].toFixed(5)}° N, {coordinates[0].toFixed(5)}° E</dd></div>{route && <div><dt>Route</dt><dd>Route {route.id} · {route.corridor}</dd></div>}</dl><button className="primary-action" onClick={reset}>Submit another report</button></div></section> : <div className="report-layout">
      <section className="form-card"><div className="form-section"><div className="form-step"><b>1</b><label>Issue category</label><span>Required</span></div><div className="issue-category-grid">{issueCategories.map(({ label, icon: Icon }) => <button key={label} type="button" aria-pressed={category === label} className={`issue-category ${category === label ? 'selected' : ''}`} onClick={() => { setCategory(label); setError('') }}><Icon size={18}/><span>{label}</span>{category === label && <CheckCircle2 className="category-check" size={17}/>}</button>)}</div></div>
        <div className="form-section"><div className="form-step"><b>2</b><label>Incident location</label><span>Pin is draggable</span></div><div className="issue-map-frame"><IssueLocationMap coordinates={coordinates} onChange={setCoordinates} adjusting={adjusting}/><div className="map-coordinates"><MapPin size={13}/>{coordinates[1].toFixed(5)}° N, {coordinates[0].toFixed(5)}° E</div></div><div className="location-summary"><div className="location-copy"><MapPin size={19}/><div><strong>Pimpri-Chinchwad, Pune</strong><span>{adjusting ? 'Tap the map or drag the pin to adjust.' : 'Approximate incident location · Illustrative map'}</span></div></div><button type="button" className={`secondary-action ${adjusting ? 'adjusting' : ''}`} onClick={() => setAdjusting((value) => !value)}>{adjusting ? 'Done adjusting' : 'Adjust Pin'}</button></div></div>
        <div className="form-section"><div className="form-step"><b>3</b><label htmlFor="issue-route">Route</label><span>Optional</span></div><select id="issue-route" className="form-select" value={routeId} onChange={(event) => setRouteId(event.target.value as CommuterRoute['id'] | '')}><option value="">Not sure / Unlisted</option>{commuterRoutes.map((item) => <option key={item.id} value={item.id}>Route {item.id}: {item.corridor}</option>)}</select></div>
        <div className="form-section"><div className="form-step"><b>4</b><label htmlFor="issue-description">Description</label><span>{category === 'Other' ? 'Required' : 'Optional'}</span></div><textarea id="issue-description" maxLength={maxDescriptionLength} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={category === 'Other' ? 'Describe the issue...' : 'Add any helpful details about the issue...'} /><div className="description-meta"><span>{category === 'Other' ? 'Please add a short description for this issue.' : 'Avoid including personal or sensitive information.'}</span><span>{description.length}/{maxDescriptionLength}</span></div></div>
        {error && <p className="form-error" role="alert">{error}</p>}<button className="primary-action" onClick={submit}>Submit Report <Send size={16}/></button>
      </section>
      <aside className="report-side-note"><div className="side-note-icon"><LocateFixed size={20}/></div><h2>Location is optional to verify</h2><p>Drag the map pin or choose <b>Adjust Pin</b> and tap a spot on the map. Route selection is optional; choose “Not sure / Unlisted” if you do not know it.</p><div className="data-note">Demo only · Nothing is submitted to a service.</div></aside>
    </div>}
  </main>
}
