import { useState } from 'react'
import { Activity, ArrowRight, ArrowUpRight, BarChart3, Check, Compass, Layers3, MapPinned, Menu, Route, ShieldCheck, TrafficCone, Waypoints, X } from 'lucide-react'
import LandingHeroMap from './LandingHeroMap'
import './landing-page.css'

const interfaces = [
  { eyebrow: 'PLANNING & ANALYTICS', title: 'Mobility Planner', href: '/planner', cta: 'Open Planner', icon: BarChart3, text: 'Explore mobility patterns, transit corridors and network insights through an integrated planning dashboard.', points: ['Mobility overview prototype', 'Route and stop exploration', 'Demand, congestion and transit gap views'], kind: 'planner' },
  { eyebrow: 'MOBILITY DATA CONTRIBUTION', title: 'Driver', href: '/driver', cta: 'Open Driver Interface', icon: MapPinned, text: 'Contribute consent-based location observations during trips through the driver interface.', points: ['Consent and vehicle selection', 'Start and end a trip', 'GPS contribution and offline sync'], kind: 'driver' },
  { eyebrow: 'LOCAL TRANSIT DISCOVERY', title: 'Commuter', href: '/commuter', cta: 'Explore Nearby', icon: Compass, text: 'Explore illustrative local corridors, stop information and commuter-focused tools.', points: ['Explore nearby vehicles and routes', 'Routes and stop sequences', 'Local demo reports and travel-time insights'], kind: 'commuter' },
]

const workflow = [
  ['01', 'Consent-Based Data Contribution', 'Drivers can voluntarily share location observations through the Driver interface after providing consent.'],
  ['02', 'Mobility Data Processing', 'Contributed observations can be received by the backend and organised for further processing.'],
  ['03', 'Mobility Analysis', 'Planner views combine mobility interfaces with illustrative route, demand and congestion examples.'],
  ['04', 'Role-Based Interfaces', 'Prototype information is presented through the Planner, Driver and Commuter experiences.'],
]

const capabilities = [
  { icon: Route, title: 'Route Intelligence', text: 'Explore illustrative transit corridors and route patterns.' },
  { icon: MapPinned, title: 'Stop Exploration', text: 'Review stop sequences and network connectivity.' },
  { icon: BarChart3, title: 'Demand Analytics', text: 'Examine illustrative mobility activity and demand patterns.' },
  { icon: TrafficCone, title: 'Congestion Insights', text: 'Explore congestion indicators and sample mobility conditions.' },
  { icon: Layers3, title: 'Transit Gap Analysis', text: 'Review areas that may have limited transit connectivity.' },
  { icon: Activity, title: 'Driver-Sourced Observations', text: 'The Driver interface can collect consent-based location observations.' },
]

function BrandMark() {
  return <span className="landing-brand-mark" aria-hidden="true"><Waypoints size={20}/></span>
}

function RolePreview({ kind }: { kind: string }) {
  if (kind === 'planner') return <div className="planner-preview" aria-hidden="true"><div className="preview-head"><span><i/>PLANNER · SAMPLE VIEW</span><b>PCMC</b></div><div className="preview-stats"><span>Corridors<strong>Sample</strong></span><span>Stops<strong>Illustrative</strong></span><span>Demand<strong>Demo</strong></span></div><div className="preview-chart">{[35,62,44,80,52,70].map((height,index)=><i key={index} style={{height:`${height}%`}}/>)}</div><small>Illustrative dashboard preview</small></div>
  if (kind === 'driver') return <div className="phone-preview" aria-hidden="true"><div className="phone-status"><span>TRIP PREVIEW</span><i/></div><div className="phone-map"><Route size={23}/><span/><b/></div><div className="phone-action">Trip controls</div><small>Driver interface preview</small></div>
  return <div className="phone-preview commuter-preview" aria-hidden="true"><div className="commuter-preview-head"><span>Pimpri → Akurdi</span><b>Sample</b></div><div className="commuter-preview-map"><i/><span/><b/></div><div className="commuter-preview-foot"><span>Shared Auto</span><span>Demo route</span></div><small>Commuter interface preview</small></div>
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => setMenuOpen(false)
  return <div className="landing-page">
    <header className="landing-header"><div className="landing-nav-wrap"><a className="landing-brand" href="/" aria-label="INTRASENSE home"><BrandMark/><span className="landing-brand-name">INTRASENSE</span><span className="landing-brand-location">Pune · PCMC Corridor</span></a><nav id="landing-mobile-navigation" className={menuOpen ? 'mobile-open' : ''} aria-label="Page navigation"><a href="#about" onClick={closeMenu}>About</a><a href="#how-it-works" onClick={closeMenu}>How It Works</a><a href="#interfaces" onClick={closeMenu}>Interfaces</a><a href="#project-info" onClick={closeMenu}>Project Information</a></nav><div className="landing-header-actions"><a className="landing-header-cta" href="#interfaces" onClick={closeMenu}>Explore Platform <ArrowRight size={16}/></a><button className="landing-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="landing-mobile-navigation" onClick={() => setMenuOpen((open) => !open)}>{menuOpen ? <X size={19}/> : <Menu size={19}/>}</button></div></div></header>

    <main>
      <section className="landing-hero"><div className="landing-container hero-grid"><div className="hero-copy"><span className="hero-kicker"><i/>INTELLIGENT URBAN MOBILITY PLATFORM</span><h1>Understanding how our cities move.</h1><p>INTRASENSE turns everyday transit movement into useful mobility insights — helping transport planners explore demand, drivers contribute consent-based mobility observations, and commuters discover local transit options.</p><div className="hero-actions"><a className="button-primary" href="#interfaces">Explore Interfaces <ArrowUpRight size={17}/></a><a className="button-secondary" href="#how-it-works">How It Works</a></div><div className="hero-points"><span><Activity/>Mobility Intelligence</span><span><Waypoints/>Crowdsourced Transit Insights</span><span><Compass/>Commuter Information</span></div></div><LandingHeroMap/></div></section>

      <section className="landing-section about-section" id="about"><div className="landing-container"><div className="section-intro"><span className="section-kicker">ABOUT INTRASENSE</span><h2>One connected view of urban mobility.</h2><p>Informal and semi-formal transit plays an important role in everyday urban mobility. INTRASENSE explores how consent-based mobility observations can help planners understand movement patterns, transit corridors and potential service gaps. The prototype brings together planning tools, driver-based data contribution and commuter-facing information.</p></div><div className="overview-grid"><article><span><Route/></span><h3>Understand Movement</h3><p>Explore route patterns, stops and mobility activity through planner and commuter interfaces.</p></article><article><span><BarChart3/></span><h3>Discover Patterns</h3><p>Review illustrative demand, congestion and transit coverage insights in a unified planning experience.</p></article><article><span><Compass/></span><h3>Improve Accessibility</h3><p>Give commuters a simple way to explore local corridors and clearly labelled illustrative service information.</p></article></div></div></section>

      <section className="landing-section interfaces-section" id="interfaces"><div className="landing-container"><div className="section-intro"><span className="section-kicker">ROLE-BASED EXPERIENCES</span><h2>Explore INTRASENSE</h2><p>Choose the experience that matches your role.</p></div><div className="role-grid">{interfaces.map(({eyebrow,title,href,cta,text,points,kind})=><a className="role-card" href={href} key={kind}><div className="role-card-content"><span className={`role-eyebrow ${kind}`}>{eyebrow}</span><h3>{title}</h3><p>{text}</p><RolePreview kind={kind}/><ul>{points.map(point=><li key={point}><Check size={15}/>{point}</li>)}</ul></div><div className="role-cta"><span>{cta}</span><ArrowRight size={17}/></div></a>)}</div></div></section>

      <section className="landing-section workflow-section" id="how-it-works"><div className="landing-container"><div className="section-intro"><span className="section-kicker">CONCEPTUAL PLATFORM WORKFLOW</span><h2>From everyday movement to mobility insights.</h2></div><div className="workflow-grid">{workflow.map(([number,title,text])=><article key={number}><span className="workflow-number">{number}</span><h3>{title}</h3><p>{text}</p></article>)}</div></div></section>

      <section className="landing-section capabilities-section"><div className="landing-container"><div className="section-intro"><span className="section-kicker">CAPABILITIES</span><h2>Designed around the mobility ecosystem.</h2></div><div className="capability-grid">{capabilities.map(({icon:Icon,title,text})=><article key={title}><Icon/><h3>{title}</h3><p>{text}</p></article>)}</div></div></section>

      <section className="landing-section technology-section" id="technology"><div className="landing-container"><div className="section-intro"><span className="section-kicker">ARCHITECTURE &amp; STACK</span><h2>Built with modern mobility technology.</h2></div><div className="technology-grid">{['React','TypeScript','Tailwind CSS','MapLibre GL','FastAPI','Python','PostgreSQL','PostGIS','TimescaleDB'].map((item)=><span key={item}><i/>{item}</span>)}</div><p className="technology-note">Technology overview for the project prototype; individual interfaces may use illustrative data and incomplete integrations.</p></div></section>

      <section className="landing-section project-section" id="project-info"><div className="project-card"><span className="section-kicker"><ShieldCheck size={16}/> PROTOTYPE TRANSPARENCY</span><h2>A mobility prototype, built for exploration.</h2><p>INTRASENSE explores how consent-based mobility observations and transit analytics can support better understanding of informal and semi-formal urban transport networks.</p><div className="project-warning"><InfoIcon/><span>Some route information, vehicle positions, demand indicators and travel estimates are illustrative synthetic data and should not be interpreted as verified live transit information. Commuter issue reports are local demo interactions and are not sent to or stored by a reporting backend.</span></div></div></section>
    </main>

    <footer className="landing-footer"><div className="landing-container"><div className="footer-grid"><div><a className="footer-brand" href="/">INTRASENSE</a><p>Intelligent Urban Mobility Platform</p><span className="footer-location">Pune · PCMC Corridor</span></div><div><h3>Platform</h3><a href="/planner">Mobility Planner</a><a href="/driver">Driver</a><a href="/commuter">Commuter</a></div><div><h3>Navigation</h3><a href="#about">About</a><a href="#how-it-works">How It Works</a><a href="#interfaces">Interfaces</a><a href="#project-info">Project Information</a></div><div><h3>Project</h3><span>Prototype / Demonstration</span></div></div><div className="footer-bottom"><span>© 2026 INTRASENSE · Pune · PCMC Corridor</span><span>Prototype Project</span></div></div></footer>
  </div>
}

function InfoIcon() { return <span className="info-icon" aria-hidden="true">i</span> }
