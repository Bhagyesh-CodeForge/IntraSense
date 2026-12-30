import { vehicleTypeConfig, type VehicleTypeId } from './vehicleTypes'

/** Data contract returned by run_pipeline(). The API does not currently expose or persist it. */
export type DemandHourlyRecord = {
  hour: string
  grid_lat: number
  grid_lon: number
  event_kind: 'pickup' | 'dropoff' | 'dwell_proxy'
  vehicle_type: VehicleTypeId
  event_count: number
}

export type DemandPipelineResult = {
  metadata?: { synthetic_prototype?: boolean; demand_semantics?: string }
  demand_hourly?: DemandHourlyRecord[]
  routes?: { route_id: string; trip_count: number }[]
  trip_route_assignments?: { trip_id: string; route_id: string; start_time?: string }[]
  insights?: string[]
  congestion_segments?: Array<{
    road_segment_id?: string
    mean_speed_kmh?: number
    free_flow_speed_kmh?: number
    speed_ratio?: number
    congestion_level?: string
  }>
  gap_analysis?: Array<{
    lat?: number
    lon?: number
    nearest_formal_stop_m?: number
    gap_flag?: boolean
    gap_note?: string
  }>
}

export type DemandFilters = {
  vehicleTypes: VehicleTypeId[]
  eventKind: 'all' | DemandHourlyRecord['event_kind']
  startDate?: string
  endDate?: string
  focusedHour: number
  periodDays?: 7 | 30
}

export type HourPoint = { hour: number; eventCount: number }
export type ZoneDensity = { id: string; gridLat: number; gridLon: number; eventCount: number }
export type WeekProfile = { period: 'Morning' | 'Midday' | 'Evening' | 'Night'; weekday: number; weekend: number }

export type DemandAnalyticsView = {
  available: boolean
  syntheticPrototype: boolean
  demandSemantics: string
  eventKinds: DemandHourlyRecord['event_kind'][]
  totalEvents: number | null
  focusedHourEvents: number | null
  highestHour: number | null
  mostActiveGrid: ZoneDensity | null
  peakWindow: { start: number; end: number; events: number } | null
  morningPeak: { start: number; end: number; events: number } | null
  eveningPeak: { start: number; end: number; events: number } | null
  hourly: HourPoint[]
  focusedZones: ZoneDensity[]
  rankedZones: ZoneDensity[]
  weekProfile: WeekProfile[]
  weekProfileAvailable: boolean
  insights: string[]
  routeAttributionAvailable: false
  routeAttributionMessage: string
  sourceRecordCount: number
}

const vehicleMatches = (recordType: VehicleTypeId, selected: VehicleTypeId[]) => selected.includes(recordType)

const datePart = (hour: string) => hour.slice(0, 10)
const hourPart = (hour: string) => new Date(hour).getUTCHours()

function aggregateByHour(records: DemandHourlyRecord[]): HourPoint[] {
  const counts = new Map<number, number>(Array.from({ length: 24 }, (_, hour) => [hour, 0]))
  for (const record of records) {
    const hour = hourPart(record.hour)
    counts.set(hour, (counts.get(hour) ?? 0) + record.event_count)
  }
  return [...counts].map(([hour, eventCount]) => ({ hour, eventCount }))
}

function aggregateZones(records: DemandHourlyRecord[]): ZoneDensity[] {
  const zones = new Map<string, ZoneDensity>()
  for (const row of records) {
    const id = `${row.grid_lat.toFixed(4)}, ${row.grid_lon.toFixed(4)}`
    const current = zones.get(id) ?? { id, gridLat: row.grid_lat, gridLon: row.grid_lon, eventCount: 0 }
    current.eventCount += row.event_count
    zones.set(id, current)
  }
  return [...zones.values()].sort((a, b) => b.eventCount - a.eventCount)
}

function derivePeakWindow(hourly: HourPoint[], firstHour = 0, lastHour = 23) {
  if (!hourly.some(point => point.eventCount > 0)) return null
  let peak = { start: firstHour, end: firstHour + 2, events: -1 }
  for (let start = firstHour; start < lastHour; start += 1) {
    const events = (hourly[start]?.eventCount ?? 0) + (hourly[start + 1]?.eventCount ?? 0)
    if (events > peak.events) peak = { start, end: start + 2, events }
  }
  return peak.events > 0 ? peak : null
}

function deriveWeekProfile(records: DemandHourlyRecord[]): { profile: WeekProfile[]; available: boolean } {
  const dates = new Map<string, number>()
  const byDatePeriod = new Map<string, number[]>()
  for (const row of records) {
    const date = datePart(row.hour)
    const day = new Date(`${date}T00:00:00Z`).getUTCDay()
    dates.set(date, day)
    const periodIndex = hourPart(row.hour) < 6 ? 3 : hourPart(row.hour) < 11 ? 0 : hourPart(row.hour) < 16 ? 1 : hourPart(row.hour) < 21 ? 2 : 3
    const key = `${date}:${periodIndex}`
    const counts = byDatePeriod.get(key) ?? [0, 0, 0, 0]
    counts[periodIndex] += row.event_count
    byDatePeriod.set(key, counts)
  }
  const weekdays = [...dates.values()].filter(day => day !== 0 && day !== 6).length
  const weekends = [...dates.values()].filter(day => day === 0 || day === 6).length
  if (weekdays < 2 || weekends < 2) return { profile: [], available: false }
  const names: WeekProfile['period'][] = ['Morning', 'Midday', 'Evening', 'Night']
  const totals = names.map((_, periodIndex) => {
    let weekday = 0, weekend = 0
    for (const [key, counts] of byDatePeriod) {
      const date = key.slice(0, 10)
      const day = dates.get(date)
      if (Number(key.slice(-1)) !== periodIndex) continue
      if (day === 0 || day === 6) weekend += counts[periodIndex]
      else weekday += counts[periodIndex]
    }
    return { period: names[periodIndex], weekday: weekday / weekdays, weekend: weekend / weekends }
  })
  return { profile: totals, available: true }
}

export function deriveDemandAnalytics(pipeline: DemandPipelineResult | null, filters: DemandFilters): DemandAnalyticsView {
  const source = pipeline?.demand_hourly ?? []
  const latestDate = source.map(row => datePart(row.hour)).sort().at(-1)
  const floorDate = (days: number) => latestDate ? new Date(new Date(`${latestDate}T00:00:00Z`).getTime() - (days - 1) * 86400000).toISOString().slice(0, 10) : undefined
  const startDate = filters.startDate ?? (filters.endDate ? undefined : floorDate(filters.periodDays ?? 30))
  const endDate = filters.endDate ?? latestDate
  const rows = source.filter(row => {
    const date = datePart(row.hour)
    return (!startDate || date >= startDate) && (!endDate || date <= endDate) &&
      (filters.eventKind === 'all' || row.event_kind === filters.eventKind) &&
      vehicleMatches(row.vehicle_type, filters.vehicleTypes)
  })
  const hourly = aggregateByHour(rows)
  const focused = rows.filter(row => hourPart(row.hour) === filters.focusedHour)
  const focusedZones = aggregateZones(focused)
  const rankedZones = focusedZones
  const weekday = deriveWeekProfile(rows)
  const kinds = [...new Set(source.map(row => row.event_kind))]
  const total = rows.reduce((sum, row) => sum + row.event_count, 0)
  const peak = derivePeakWindow(hourly)
  const morningPeak = derivePeakWindow(hourly, 5, 12)
  const eveningPeak = derivePeakWindow(hourly, 12, 23)
  const selectedHourCount = hourly.find(point => point.hour === filters.focusedHour)?.eventCount ?? 0
  const selectedKinds = [...new Set(rows.map(row => row.event_kind))]
  const semantics = selectedKinds.length === 1 && selectedKinds[0] === 'dwell_proxy'
    ? `Dwell-Based Proxy Demand · not confirmed passenger counts${pipeline?.metadata?.synthetic_prototype ? ' · synthetic prototype' : ''}`
    : selectedKinds.some(kind => kind === 'dwell_proxy') && selectedKinds.some(kind => kind === 'pickup' || kind === 'dropoff') ? `Explicit pickup/drop-off labels and dwell-proxy events${pipeline?.metadata?.synthetic_prototype ? ' · synthetic prototype' : ''}`
      : selectedKinds.some(kind => kind === 'pickup' || kind === 'dropoff') ? `Explicit ${selectedKinds.filter(kind => kind === 'pickup' || kind === 'dropoff').join(' / ')} event labels${pipeline?.metadata?.synthetic_prototype ? ' · synthetic prototype' : ''}`
      : pipeline?.metadata?.demand_semantics ?? 'Demand event semantics unavailable'
  const derivedInsights: string[] = []
  if (peak && total > 0) derivedInsights.push(`Highest two-hour sample window: ${String(peak.start).padStart(2, '0')}:00–${String(peak.end).padStart(2, '0')}:00, derived from the filtered hourly aggregation.`)
  if (rankedZones[0]) derivedInsights.push(`Highest event density is in grid cell ${rankedZones[0].id}; this is a coordinate grid, not a named district.`)
  return {
    available: source.length > 0,
    syntheticPrototype: pipeline?.metadata?.synthetic_prototype ?? false,
    demandSemantics: semantics,
    eventKinds: kinds,
    totalEvents: rows.length ? total : null,
    focusedHourEvents: focused.length ? selectedHourCount : null,
    highestHour: total ? hourly.reduce((best, point) => point.eventCount > best.eventCount ? point : best, hourly[0]).hour : null,
    mostActiveGrid: focusedZones[0] ?? null,
    peakWindow: peak,
    morningPeak,
    eveningPeak,
    hourly,
    focusedZones,
    rankedZones,
    weekProfile: weekday.profile,
    weekProfileAvailable: weekday.available,
    insights: (pipeline?.insights?.length && filters.eventKind === 'all' && filters.vehicleTypes.length === vehicleTypeConfig.length && rows.length === source.length ? pipeline.insights : derivedInsights).slice(0, 3),
    routeAttributionAvailable: false,
    routeAttributionMessage: 'The persisted demand_hourly rows do not include a trip_id or route_id. Route assignments exist separately in the pipeline result, but the aggregates cannot be joined to them, so route-level hourly activity cannot be calculated from the current contract.',
    sourceRecordCount: source.length,
  }
}
