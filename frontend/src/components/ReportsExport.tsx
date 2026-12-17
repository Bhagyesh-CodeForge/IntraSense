import { useMemo, useState } from 'react'
import { Download, FileText, Map, Sparkles, TableProperties } from 'lucide-react'
import './ReportsExport.css'
import { csvRows, deriveReportsData, reportAreaOptions, reportCategoryOptions, reportsGeoJson, type ReportArea, type ReportCategory, type ReportDays, type ReportsData } from '../data/reportsData'
import { vehicleTypeConfig, vehicleTypeLabel } from '../data/vehicleTypes'

type ExportFormat = 'Preview' | 'PDF' | 'CSV' | 'GeoJSON'
type GeneratedReport = { id: number; date: string; coverage: string; category: string; format: ExportFormat; filename: string }

function formatDate(date: Date) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date) + ' IST'
}

function areaLabel(area: ReportArea) { return reportAreaOptions.find(option => option.value === area)?.label ?? 'All Pune PMRC' }

function observations(data: ReportsData): string[] {
  const worst = data.congestion.mostCongested
  const topGap = data.gaps.slice().sort((a, b) => b.eventCount - a.eventCount)[0]
  const comparison = data.previousDemandProxyEvents === null ? null : data.demandProxyEvents - data.previousDemandProxyEvents
  return [
    data.routes.length ? `${data.routes.length} synthetic candidate corridor${data.routes.length === 1 ? '' : 's'} match the selected geography and vehicle type.` : 'No candidate corridors match the selected geography and vehicle type.',
    comparison === null ? `${data.demandProxyEvents.toLocaleString()} dwell-proxy activity events are included in the selected demand window.` : `Dwell-proxy activity is ${Math.abs(comparison).toLocaleString()} events ${comparison >= 0 ? 'higher' : 'lower'} than the previous equal-length sample window.`,
    worst ? `The lowest sample speed ratio is ${worst.id} (${worst.speedRatio.toFixed(2)}× free-flow) across the congestion fixture.` : 'No congestion observations match the selected filters.',
    `${data.stops.length} synthetic stop candidates and ${data.gaps.length} illustrative gap candidates match the selected filters. These are separate snapshots, not a unified network inventory.`,
    topGap ? `The largest filtered gap sample is ${topGap.id} with ${topGap.eventCount.toLocaleString()} dwell-proxy events and a ${topGap.nearestDistanceM.toLocaleString()} m distance to an illustrative stop point.` : 'No illustrative gap candidates match the selected filters.',
  ]
}

function executiveSummary(data: ReportsData) {
  return `This ${data.filters.category.toLowerCase()} covers ${areaLabel(data.filters.area)} for a ${data.filters.days}-day sample window${data.filters.vehicle === 'all' ? '' : ` and ${vehicleTypeLabel(data.filters.vehicle)}`}. The selected fixtures contain ${data.routes.length} candidate corridors, ${data.stops.length} candidate stop clusters, ${data.demandProxyEvents.toLocaleString()} synthetic dwell-proxy activity events, ${data.congestion.segments.length} congestion sample segments, and ${data.gaps.length} illustrative gap candidates. These collections come from separate screen fixtures and must not be interpreted as one joined or validated dataset.`
}

function reportText(data: ReportsData, generatedAt: Date) {
  const topSegments = data.congestion.segments.slice(0, 3)
  const topStops = data.stops.slice(0, 5)
  const topGaps = data.gaps.slice().sort((a, b) => b.eventCount - a.eventCount).slice(0, 5)
  const lines = [
    'INTRASENSE - PMRC MOBILITY ANALYSIS SUMMARY',
    `Generated: ${formatDate(generatedAt)}`,
    `Category: ${data.filters.category}`,
    `Area: ${areaLabel(data.filters.area)} | Window: ${data.filters.days} sample days | Vehicle: ${data.filters.vehicle === 'all' ? 'All canonical types' : vehicleTypeLabel(data.filters.vehicle)}`,
    '', 'EXECUTIVE SUMMARY', executiveSummary(data),
    '', 'MOBILITY NETWORK OVERVIEW', `Candidate corridors: ${data.routes.length}. Candidate route sample trips (fixture snapshot): ${data.routes.reduce((sum, route) => sum + route.trips, 0).toLocaleString()}.`,
    ...data.routes.map(route => `- ${route.id} ${route.name}: ${route.trips.toLocaleString()} sample trips; ${route.stopCount} candidate stop clusters.`),
    '', 'DEMAND / ACTIVITY SUMMARY', `Dwell-based proxy activity: ${data.demandProxyEvents.toLocaleString()} synthetic events. This is not passenger boarding or alighting data.`,
    data.previousDemandProxyEvents === null ? 'Comparison: unavailable or not selected for the configured sample window.' : `Previous equal-length sample window: ${data.previousDemandProxyEvents.toLocaleString()} events.`,
    '', 'CONGESTION ANALYSIS', `Segments in filtered sample: ${data.congestion.segments.length}; congested (<0.80 free-flow): ${data.congestion.congestedCount}; severe: ${data.congestion.severeCount}.`,
    ...topSegments.map(segment => `- ${segment.id} ${segment.name}: ${segment.meanSpeedKmh.toFixed(1)} km/h mean, ${segment.speedRatio.toFixed(2)}x free-flow.`),
    '', 'STOP-CANDIDATE SUMMARY', `Synthetic candidate stop clusters: ${data.stops.length}. Counts below are dwell-proxy events, not boardings.`,
    ...topStops.map(stop => `- ${stop.id} ${stop.name}: ${stop.eventCount} sample dwell events; median dwell ${Math.round(stop.medianDwellSeconds / 60)} min.`),
    '', 'TRANSIT COVERAGE / GAP SUMMARY', `Illustrative candidate gap cells beyond 500 m: ${data.gaps.length}; associated synthetic dwell-proxy events: ${data.gapProxyEvents.toLocaleString()}. Coverage points are synthetic, not verified official stops.`,
    ...topGaps.map(gap => `- ${gap.id} ${gap.name}: ${gap.nearestDistanceM} m from illustrative stop point; ${gap.eventCount} sample dwell-proxy events.`),
    '', 'KEY OBSERVATIONS', ...observations(data).map((item, index) => `${index + 1}. ${item}`),
    '', 'PROVENANCE AND LIMITATIONS',
    'Synthetic demonstration data is used throughout. Dwell-proxy activity is not passenger boarding/alighting data. Candidate stops are not verified official stops. Candidate gap areas are not confirmed real-world underserved areas. Congestion, routes, stops, demand and gaps use separate fixtures and sample windows; they are illustrative, not validated official transport statistics. Route, stop and gap fixtures are undated snapshots and are not filtered by the selected date range.',
  ]
  return lines
}

function ascii(value: string) {
  return value.replace(/[–—]/g, '-').replace(/[×]/g, 'x').replace(/[·]/g, '|').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[^\x20-\x7E]/g, '?')
}

function wrapPdfLines(lines: string[]) {
  return lines.flatMap(line => {
    const safe = ascii(line)
    if (!safe) return ['']
    const wrapped: string[] = []
    for (let index = 0; index < safe.length; index += 94) wrapped.push(safe.slice(index, index + 94))
    return wrapped
  })
}

function createPdf(lines: string[]): ArrayBuffer {
  const wrapped = wrapPdfLines(lines)
  const pageLines = Array.from({ length: Math.ceil(wrapped.length / 51) }, (_, index) => wrapped.slice(index * 51, (index + 1) * 51))
  const objects: string[] = []
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${pageLines.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${pageLines.length} >>`)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  pageLines.forEach((page, index) => {
    const pageId = 4 + index * 2, contentId = pageId + 1
    const content = `BT /F1 9 Tf 48 790 Td 13 TL ${page.map(line => `(${line.replace(/[()\\]/g, char => `\\${char}`)}) Tj T*`).join(' ')} ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`)
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  })
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => { offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  return new TextEncoder().encode(pdf).buffer as ArrayBuffer
}

function csvString(rows: string[][]) {
  return '\uFEFF' + rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n')
}

function downloadBlob(filename: string, mimeType: string, content: BlobPart) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function ReportsExport() {
  const [days, setDays] = useState<ReportDays>(7)
  const [area, setArea] = useState<ReportArea>('all')
  const [vehicle, setVehicle] = useState<'all' | (typeof vehicleTypeConfig)[number]['id']>('all')
  const [category, setCategory] = useState<ReportCategory>(reportCategoryOptions[0])
  const [comparison, setComparison] = useState<'none' | 'previous'>('none')
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null)
  const [recentReports, setRecentReports] = useState<GeneratedReport[]>([])
  const [exportNotice, setExportNotice] = useState('')
  const data = useMemo(() => deriveReportsData({ days, area, vehicle, category, comparison }), [days, area, vehicle, category, comparison])
  const reportIsEmpty = data.routes.length + data.stops.length + data.demandCells.length + data.congestion.segments.length + data.gaps.length === 0
  const reportDate = generatedAt ? formatDate(generatedAt) : 'Draft preview · not generated yet'

  const addRecent = (format: ExportFormat, filename: string, at = new Date()) => {
    setRecentReports(current => [{ id: at.getTime() + Math.random(), date: formatDate(at), coverage: areaLabel(area), category, format, filename }, ...current].slice(0, 8))
  }
  const generateReport = () => {
    const now = new Date()
    setGeneratedAt(now)
    addRecent('Preview', 'In-browser report preview', now)
    setExportNotice('Report preview generated from the current filters.')
  }
  const doExport = (format: Exclude<ExportFormat, 'Preview'>) => {
    const now = new Date()
    const slug = category.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    if (format === 'PDF') {
      const filename = `intrasense-${slug}-${days}d-sample.pdf`
      downloadBlob(filename, 'application/pdf', createPdf(reportText(data, now)))
      addRecent(format, filename, now)
      setExportNotice(`PDF prepared: ${filename}`)
    } else if (format === 'CSV') {
      const filename = `intrasense-${slug}-${days}d-sample.csv`
      downloadBlob(filename, 'text/csv;charset=utf-8', csvString(csvRows(data)))
      addRecent(format, filename, now)
      setExportNotice(`CSV prepared: ${filename}`)
    } else if (data.spatialFeatures.length) {
      const filename = `intrasense-${slug}-${days}d-sample.geojson`
      const output = { ...reportsGeoJson(data), metadata: { dataset: 'INTRASENSE synthetic illustrative report export', validated: false, filters: { days, area: areaLabel(area), vehicle: vehicle === 'all' ? 'all canonical vehicle types' : vehicleTypeLabel(vehicle) }, provenance: data.provenance } }
      downloadBlob(filename, 'application/geo+json', JSON.stringify(output, null, 2))
      addRecent(format, filename, now)
      setExportNotice(`GeoJSON prepared: ${filename}`)
    } else {
      setExportNotice('GeoJSON export is unavailable because no matching geographical data exists for these filters.')
    }
  }

  const worst = data.congestion.mostCongested
  const topGap = data.gaps.slice().sort((a, b) => b.eventCount - a.eventCount)[0]
  const modeTotal = data.vehicleActivity.reduce((sum, mode) => sum + mode.events, 0)

  return <div className="reports-export space-y-5">
    <section className="rp-heading"><div><div className="rp-title-row"><h1>Reports &amp; Export</h1><span className="rp-badge"><i />Synthetic Demo Data</span></div><p>Generate a filtered mobility summary and export the underlying illustrative analytical and spatial samples.</p></div></section>
    <section className="rp-config" aria-label="Report configuration"><div className="rp-config-grid">
      <Field label="Date Range"><select value={days} onChange={event => setDays(Number(event.target.value) as ReportDays)}><option value={7}>Sample Period 7D</option><option value={14}>Sample Period 14D</option><option value={30}>Sample Period 30D</option></select></Field>
      <Field label="Geographic Area"><select value={area} onChange={event => setArea(event.target.value as ReportArea)}>{reportAreaOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
      <Field label="Vehicle Type"><select value={vehicle} onChange={event => setVehicle(event.target.value as typeof vehicle)}><option value="all">All canonical types</option>{vehicleTypeConfig.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}</select></Field>
      <Field label="Report Category"><select value={category} onChange={event => setCategory(event.target.value as ReportCategory)}>{reportCategoryOptions.map(option => <option key={option} value={option}>{option}</option>)}</select></Field>
      <Field label="Comparison Period"><select value={comparison} onChange={event => setComparison(event.target.value as 'none' | 'previous')}><option value="none">None</option><option value="previous">Previous equal-length window</option></select></Field>
      <button className="rp-generate" type="button" onClick={generateReport}><Sparkles size={15} />Generate Report</button>
    </div><p className="rp-date-caption mt-2">Demand and congestion use their available {days}-day sample windows. Route, stop and gap candidate fixtures are undated snapshots and cannot be date-filtered.</p></section>
    <section className="rp-kpis" aria-label="Report summary metrics"><Kpi label="CANDIDATE ROUTES" value={data.routes.length.toLocaleString()} note="Filtered synthetic route fixture" /><Kpi label="CANDIDATE STOP CLUSTERS" value={data.stops.length.toLocaleString()} note="Not verified official stops" /><Kpi label="DWELL-PROXY EVENTS" value={data.demandProxyEvents.toLocaleString()} note="Not passenger boardings or alightings" /><Kpi label="CONGESTED SEGMENTS" value={`${data.congestion.congestedCount} / ${data.congestion.segments.length}`} note="Segments below 0.80× sample free-flow" /></section>
    <section className="rp-workspace">
      <article className="rp-card rp-preview"><header className="rp-preview-header"><div><h2>{category} · Pune Metropolitan Region</h2><p>Generated: {reportDate} · Scope: {areaLabel(area)} · Sample {days}D</p></div><span className="rp-draft-tag">{generatedAt ? 'Generated preview' : 'Sample preview'}</span></header>
        <div className="rp-doc-body">
          <DocSection title="1. Executive Summary"><p>{executiveSummary(data)}</p></DocSection>
          <section className="rp-doc-section"><h3>2. Mobility Network Overview</h3><div className="rp-network-summary"><MiniStat label="Candidate corridors" value={data.routes.length.toLocaleString()} /><MiniStat label="Sample route trips*" value={data.routes.reduce((sum, route) => sum + route.trips, 0).toLocaleString()} /><MiniStat label="Stop candidates" value={data.stops.length.toLocaleString()} /></div><div className="rp-mode-grid">{data.vehicleActivity.map((mode, index) => <div className="rp-mode" key={mode.type}><div className="rp-mode-head"><span>{vehicleTypeLabel(mode.type)}</span><strong>{mode.events.toLocaleString()}</strong></div><div className="rp-mode-bar"><i style={{ width: `${modeTotal ? mode.events / modeTotal * 100 : 0}%`, backgroundColor: vehicleTypeConfig[index].color }} /></div></div>)}</div><p className="rp-date-caption mt-2">* Route trips are snapshot values in the candidate route fixture and are not adjusted to the selected date range.</p></section>
          <section className="rp-doc-section"><h3>3. Demand / Activity Summary</h3><p>{data.demandProxyEvents.toLocaleString()} synthetic dwell-proxy events across {data.demandCells.length} filtered grid cells. These are activity proxies, not confirmed passenger demand. {comparison === 'previous' ? data.previousDemandProxyEvents === null ? 'Previous equal-length comparison is unavailable for the full 30-day window.' : `Previous equal-length window: ${data.previousDemandProxyEvents.toLocaleString()} events.` : 'No comparison period selected.'}</p></section>
          <section className="rp-analysis-grid"><div className="rp-analysis-box"><h4>4. Congestion Analysis</h4><p>{data.congestion.segments.length} filtered sample segments; {data.congestion.congestedCount} below 0.80× free-flow and {data.congestion.severeCount} severe.</p>{worst && <p className="mt-2"><strong>{worst.name}</strong><br />{worst.meanSpeedKmh.toFixed(1)} km/h average · {worst.speedRatio.toFixed(2)}× free-flow</p>}</div><div className="rp-analysis-box"><h4>5. Stop &amp; Transit Gap Summary</h4><p>{data.stops.length} synthetic stop candidates and {data.gaps.length} illustrative gap candidates. Gap sample activity totals {data.gapProxyEvents.toLocaleString()} dwell-proxy events.</p>{topGap && <p className="mt-2"><strong>{topGap.name}</strong><br />{topGap.nearestDistanceM.toLocaleString()} m from illustrative point · {topGap.eventCount} sample events</p>}</div></section>
          <DocSection title="6. Key Observations"><ul className="rp-observations">{observations(data).map((item, index) => <li key={index}>{item}</li>)}</ul></DocSection>
          <div className="rp-provenance"><strong>Provenance &amp; limitations:</strong> Synthetic demonstration data is used throughout. Dwell-proxy activity is not passenger boarding/alighting data. Candidate stops are not verified official stops. Candidate gap areas are not confirmed real-world underserved areas. These separate fixtures are illustrative, not validated official transport statistics.</div>
        </div>
      </article>
      <aside className="rp-card rp-export-panel"><div className="rp-export-head"><h2>Export Centre</h2><p>Files are generated from current filters and fixture data.</p></div>
        <ExportCard icon={<FileText size={18} />} title="PDF Summary Report" detail="Readable executive summary, metrics, key observations and provenance." primary onClick={() => doExport('PDF')} buttonText="Download PDF" />
        <ExportCard icon={<TableProperties size={18} />} title="CSV Analytical Data" detail="Filtered route, demand, congestion, stop and gap records with provenance columns." onClick={() => doExport('CSV')} buttonText="Download CSV" disabled={reportIsEmpty} />
        <ExportCard icon={<Map size={18} />} title="GeoJSON Geographical Data" detail="Filtered route lines, demand grid points, congestion segments, stop candidates and gap cells." onClick={() => doExport('GeoJSON')} buttonText="Download GeoJSON" disabled={!data.spatialFeatures.length} />
        <div className="rp-limit-note">Route, stop and gap geometries are synthetic candidates. GeoJSON properties preserve sample provenance and unvalidated status.</div><div className="rp-export-note" aria-live="polite">{exportNotice}</div>
      </aside>
    </section>
    <section className="rp-card rp-recent"><header className="rp-recent-head"><h2>Recent Reports</h2><span>{recentReports.length} generated this session</span></header>{recentReports.length ? <div className="rp-table-wrap"><table className="rp-table"><thead><tr><th>Report Name</th><th>Generated Date</th><th>Geographic Coverage</th><th>Report Type</th><th>Format</th><th>Status / File</th></tr></thead><tbody>{recentReports.map(report => <tr key={report.id}><td>{report.category}</td><td>{report.date}</td><td>{report.coverage}</td><td>{report.category}</td><td>{report.format}</td><td>{report.filename}</td></tr>)}</tbody></table></div> : <div className="rp-empty">No reports generated in this session yet. Generate a report or export a file to add it here.</div>}</section>
  </div>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="rp-field"><label>{label}</label>{children}</div> }
function Kpi({ label, value, note }: { label: string; value: string; note: string }) { return <article className="rp-card rp-kpi"><div className="rp-kpi-label">{label}</div><div className="rp-kpi-value">{value}</div><div className="rp-kpi-note">{note}</div></article> }
function MiniStat({ label, value }: { label: string; value: string }) { return <div className="rp-mini-stat"><span>{label}</span><strong>{value}</strong></div> }
function DocSection({ title, children }: { title: string; children: React.ReactNode }) { return <section className="rp-doc-section"><h3>{title}</h3>{children}</section> }
function ExportCard({ icon, title, detail, onClick, buttonText, disabled = false, primary = false }: { icon: React.ReactNode; title: string; detail: string; onClick: () => void; buttonText: string; disabled?: boolean; primary?: boolean }) { return <div className="rp-export-card"><div className="flex items-start gap-3"><div className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-teal-800">{icon}</div><div><h3>{title}</h3><p>{detail}</p></div></div><button className={`rp-export-button ${primary ? 'primary' : ''}`} type="button" onClick={onClick} disabled={disabled}><Download size={14} />{buttonText}</button>{disabled && <span className="rp-date-caption">No matching records are available for this export.</span>}</div> }
