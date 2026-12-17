import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { getDemandAnalyticsDemo } from './demandAnalyticsDemo'
import type { DemandDemoRecord } from './demandAnalyticsDemo'
import { deriveCongestionView, type CongestionArea, type CongestionPeriod } from './congestionDemo'
import { candidateRoutes, type CandidateRoute } from './routeExplorerSamples'
import { deriveGapCandidates, filterGapCandidates, gapCellGeoJson, type GapAreaId, type GapView } from './transitGapDemo'
import { stopExplorerDemo, type StopExplorerCandidate } from './stopExplorerDemo'
import { vehicleTypeConfig, type VehicleTypeId } from './vehicleTypes'

export type ReportArea = 'all' | 'south' | 'west' | 'central' | 'east'
export type ReportDays = 7 | 14 | 30
export type ReportCategory = 'Comprehensive Network Summary' | 'Congestion & Bottleneck Audit' | 'Transit Gap & Stop Coverage'
export type ReportFilters = { days: ReportDays; area: ReportArea; vehicle: 'all' | VehicleTypeId; category: ReportCategory; comparison: 'none' | 'previous' }
export type DemandCellSummary = { lat: number; lon: number; area: string; eventCount: number }

export type ReportsData = {
  filters: ReportFilters
  routes: CandidateRoute[]
  stops: StopExplorerCandidate[]
  demandCells: DemandCellSummary[]
  demandProxyEvents: number
  previousDemandProxyEvents: number | null
  comparisonAvailable: boolean
  congestion: ReturnType<typeof deriveCongestionView>
  gaps: GapView[]
  gapProxyEvents: number
  vehicleActivity: { type: VehicleTypeId; events: number }[]
  spatialFeatures: Feature<Geometry>[]
  provenance: string
}

export const reportAreaOptions: { value: ReportArea; label: string }[] = [
  { value: 'all', label: 'All Pune PMRC' },
  { value: 'west', label: 'Hinjawadi–Wakad IT Corridor' },
  { value: 'south', label: 'Swargate–Katraj South' },
  { value: 'central', label: 'Kothrud–Deccan Core' },
  { value: 'east', label: 'Pune Station–Hadapsar East' },
]

export const reportCategoryOptions: ReportCategory[] = [
  'Comprehensive Network Summary',
  'Congestion & Bottleneck Audit',
  'Transit Gap & Stop Coverage',
]

const includesArea = (selected: ReportArea, source: ReportArea) => selected === 'all' || selected === source
const routeAreaMap: Record<string, ReportArea> = { 'South Pune': 'south', 'West IT Corridor': 'west', 'Central Core': 'central', 'East Corridor': 'east' }
const congestionAreaMap: Record<ReportArea, 'all' | CongestionArea> = { all: 'all', west: 'West IT Corridor', south: 'South Pune', central: 'Central Core', east: 'East Corridor' }
const gapAreaMap: Record<GapAreaId, ReportArea> = { west: 'west', south: 'south', central: 'central', east: 'east', southeast: 'south' }
const routeArea = (route: CandidateRoute): ReportArea => routeAreaMap[route.area] ?? 'all'
const congestionArea = (area: ReportArea): 'all' | CongestionArea => congestionAreaMap[area]
const gapArea = (gap: GapView): ReportArea => gapAreaMap[gap.areaId]
const stopArea = (stop: StopExplorerCandidate): ReportArea => {
  if (/hinjawadi|wakad/i.test(stop.area)) return 'west'
  if (/swargate|katraj/i.test(stop.area)) return 'south'
  if (/kothrud|deccan/i.test(stop.area)) return 'central'
  if (/hadapsar|station/i.test(stop.area)) return 'east'
  return 'all'
}
const vehicleTypes = vehicleTypeConfig.map(({ id }) => id)

function demandRecords(filters: ReportFilters, days: number, offsetDays = 0): DemandDemoRecord[] {
  const source = getDemandAnalyticsDemo().demand_hourly
  const latest = source.reduce((max, row) => row.hour > max ? row.hour : max, '')
  const end = new Date(`${latest.slice(0, 10)}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() - offsetDays)
  const start = new Date(end)
  start.setUTCDate(start.getUTCDate() - days + 1)
  const startDay = start.toISOString().slice(0, 10), endDay = end.toISOString().slice(0, 10)
  return source.filter(row => {
    const rowDay = row.hour.slice(0, 10)
    return rowDay >= startDay && rowDay <= endDay && row.event_kind === 'dwell_proxy' &&
      (filters.vehicle === 'all' || row.vehicle_type === filters.vehicle) &&
      (filters.area === 'all' || row.sample_area === filters.area)
  })
}

function buildSpatialFeatures(data: Omit<ReportsData, 'spatialFeatures'>): Feature<Geometry>[] {
  const features: Feature<Geometry>[] = []
  for (const route of data.routes) features.push({ type: 'Feature', properties: { dataset: 'synthetic candidate routes', id: route.id, name: route.name, area: route.area, vehicle_types: route.vehicles, sample_trips: route.trips, validated: false }, geometry: { type: 'LineString', coordinates: route.coordinates } })
  for (const stop of data.stops) features.push({ type: 'Feature', properties: { dataset: 'synthetic candidate stops', id: stop.id, name: stop.name, area: stop.area, vehicle_types: stop.vehicleTypes, dwell_proxy_event_count: stop.eventCount, median_dwell_seconds: stop.medianDwellSeconds, official_stop: false }, geometry: { type: 'Point', coordinates: stop.coordinates } })
  features.push(...gapCellGeoJson(data.gaps).features.map(feature => ({ ...feature, properties: { ...feature.properties, dataset: 'synthetic candidate gap cells', validated: false } } as Feature<Geometry>)))
  for (const segment of data.congestion.segments) features.push({ type: 'Feature', properties: { dataset: 'synthetic congestion sample', id: segment.id, name: segment.name, area: segment.area, vehicle_types: segment.vehicleTypes, average_speed_kmh: segment.meanSpeedKmh, free_flow_speed_kmh: segment.freeFlowSpeedKmh, speed_ratio: segment.speedRatio, observation_count: segment.pingCount }, geometry: { type: 'LineString', coordinates: segment.coordinates } })
  for (const cell of data.demandCells) features.push({ type: 'Feature', properties: { dataset: 'synthetic demand hourly fixture', area: cell.area, event_kind: 'dwell_proxy', dwell_proxy_event_count: cell.eventCount }, geometry: { type: 'Point', coordinates: [cell.lon, cell.lat] } })
  return features
}

export function deriveReportsData(filters: ReportFilters): ReportsData {
  const selectedVehicles = filters.vehicle === 'all' ? vehicleTypes : [filters.vehicle]
  const areaMatches = (source: ReportArea) => includesArea(filters.area, source)
  const routes = candidateRoutes.filter(route => areaMatches(routeArea(route)) && route.vehicles.some(type => selectedVehicles.includes(type)))
  const stops = stopExplorerDemo.filter(stop => areaMatches(stopArea(stop)) && stop.vehicleTypes.some(type => selectedVehicles.includes(type)))
  const demandCurrent = demandRecords(filters, filters.days)
  const demandPrevious = filters.comparison === 'previous' && filters.days < 30 ? demandRecords(filters, filters.days, filters.days) : []
  const demandSource = getDemandAnalyticsDemo().demand_hourly
  const coveredDates = new Set(demandSource.map(row => row.hour.slice(0, 10))).size
  const comparisonAvailable = filters.comparison === 'previous' && filters.days < 30 && coveredDates >= filters.days * 2
  const demandCellsMap = new Map<string, DemandCellSummary>()
  for (const row of demandCurrent) {
    const key = `${row.grid_lat}|${row.grid_lon}|${row.sample_area}`
    const cell = demandCellsMap.get(key) ?? { lat: row.grid_lat, lon: row.grid_lon, area: row.sample_area, eventCount: 0 }
    cell.eventCount += row.event_count
    demandCellsMap.set(key, cell)
  }
  const congestion = deriveCongestionView({ area: congestionArea(filters.area), vehicleTypes: selectedVehicles, period: `${filters.days}d` as CongestionPeriod, time: 'all' })
  const gaps = filterGapCandidates(deriveGapCandidates(selectedVehicles), {
    areaId: filters.area === 'all' ? undefined : (filters.area === 'south' ? undefined : filters.area) as GapAreaId | undefined,
  }).filter(gap => areaMatches(gapArea(gap)))
  const gapProxyEvents = gaps.reduce((sum, gap) => sum + gap.eventCount, 0)
  const vehicleActivity = vehicleTypes.map(type => ({ type, events: demandCurrent.filter(row => row.vehicle_type === type).reduce((sum, row) => sum + row.event_count, 0) }))
  const base = {
    filters, routes, stops, demandCells: [...demandCellsMap.values()],
    demandProxyEvents: demandCurrent.reduce((sum, row) => sum + row.event_count, 0),
    previousDemandProxyEvents: comparisonAvailable ? demandPrevious.reduce((sum, row) => sum + row.event_count, 0) : null,
    comparisonAvailable, congestion, gaps, gapProxyEvents, vehicleActivity,
    provenance: 'This report combines separate synthetic screen fixtures. Route, stop and gap samples are undated snapshots; demand and congestion use their own sample windows. All figures are illustrative and are not validated official transport statistics.',
  }
  return { ...base, spatialFeatures: buildSpatialFeatures(base) }
}

export function csvRows(data: ReportsData): string[][] {
  const rows: string[][] = [['dataset', 'record_type', 'id', 'name', 'area', 'vehicle_types', 'metric', 'value', 'unit', 'provenance']]
  rows.push(['report_scope', data.filters.category, '', 'Selected report filters', reportAreaOptions.find(option => option.value === data.filters.area)?.label ?? 'All Pune PMRC', data.filters.vehicle === 'all' ? 'all canonical vehicle types' : data.filters.vehicle, 'sample_window_days', String(data.filters.days), 'days', data.provenance])
  for (const route of data.routes) {
    rows.push(['candidate_routes', 'candidate_route', route.id, route.name, route.area, route.vehicles.join('|'), 'sample_trips', String(route.trips), 'trips', 'synthetic illustrative; not validated'])
    rows.push(['candidate_routes', 'candidate_route', route.id, route.name, route.area, route.vehicles.join('|'), 'candidate_stop_clusters', String(route.stopCount), 'clusters', 'synthetic illustrative; not validated'])
  }
  for (const stop of data.stops) {
    rows.push(['stop_candidates', 'candidate_stop', stop.id, stop.name, stop.area, stop.vehicleTypes.join('|'), 'dwell_proxy_event_count', String(stop.eventCount), 'events', 'synthetic; not passenger boardings'])
    rows.push(['stop_candidates', 'candidate_stop', stop.id, stop.name, stop.area, stop.vehicleTypes.join('|'), 'median_dwell_seconds', String(stop.medianDwellSeconds), 'seconds', 'synthetic candidate cluster statistic'])
  }
  for (const cell of data.demandCells) rows.push(['demand_hourly', 'grid_cell', `${cell.lat},${cell.lon}`, '', cell.area, data.filters.vehicle === 'all' ? 'all selected' : data.filters.vehicle, 'dwell_proxy_event_count', String(cell.eventCount), 'events', 'synthetic dwell proxy; not passenger counts'])
  for (const segment of data.congestion.segments) {
    rows.push(['congestion', 'road_segment', segment.id, segment.name, segment.area, segment.vehicleTypes.join('|'), 'mean_speed_kmh', String(Number(segment.meanSpeedKmh.toFixed(2))), 'km/h', 'synthetic illustrative congestion sample'])
    rows.push(['congestion', 'road_segment', segment.id, segment.name, segment.area, segment.vehicleTypes.join('|'), 'speed_ratio', String(Number(segment.speedRatio.toFixed(4))), 'ratio', 'synthetic illustrative congestion sample'])
    rows.push(['congestion', 'road_segment', segment.id, segment.name, segment.area, segment.vehicleTypes.join('|'), 'observation_count', String(segment.pingCount), 'observations', 'synthetic illustrative congestion sample'])
  }
  for (const gap of data.gaps) {
    rows.push(['gap_analysis', 'candidate_gap_cell', gap.id, gap.name, gap.area, gap.vehicleTypes.join('|'), 'dwell_proxy_events', String(gap.eventCount), 'events', 'synthetic candidate; not confirmed underserved area'])
    rows.push(['gap_analysis', 'candidate_gap_cell', gap.id, gap.name, gap.area, gap.vehicleTypes.join('|'), 'nearest_illustrative_stop_distance', String(gap.nearestDistanceM), 'meters', 'synthetic candidate; not confirmed underserved area'])
  }
  return rows
}

export function reportsGeoJson(data: ReportsData): FeatureCollection<Geometry> {
  return { type: 'FeatureCollection', features: data.spatialFeatures }
}
