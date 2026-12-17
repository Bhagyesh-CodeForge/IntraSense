import type { FeatureCollection, LineString } from 'geojson'
import { vehicleFilterOptions, type VehicleTypeId } from './vehicleTypes'

export type CongestionArea = 'West IT Corridor' | 'South Pune' | 'Central Core' | 'East Corridor'
export type CongestionVehicle = VehicleTypeId
export type CongestionPeriod = '7d' | '14d' | '30d'
export type CongestionTime = 'all' | 'morning' | 'evening'
export type CongestionLevel = 'severe' | 'high' | 'moderate' | 'low'

type SegmentDefinition = {
  id: string
  name: string
  area: CongestionArea
  coordinates: [number, number][]
  freeFlow: number
  baseSpeed: number
  vehicles: CongestionVehicle[]
  sampleCount: number
}

export type CongestionSample = {
  segmentId: string
  timestamp: string
  vehicleType: CongestionVehicle
  observedSpeedKmh: number
  freeFlowSpeedKmh: number
}

export type CongestionSegmentView = {
  id: string
  name: string
  area: CongestionArea
  coordinates: [number, number][]
  vehicleTypes: CongestionVehicle[]
  meanSpeedKmh: number
  freeFlowSpeedKmh: number
  speedRatio: number
  pingCount: number
  congestionLevel: CongestionLevel
}

export type CongestionView = {
  segments: CongestionSegmentView[]
  observations: CongestionSample[]
  hourly: { hour: number; observedSpeed: number | null; freeFlowSpeed: number | null; sampleCount: number }[]
  vehicleRatios: { vehicleType: CongestionVehicle; speedRatio: number | null }[]
  averageSpeed: number | null
  averageRatio: number | null
  congestedCount: number
  severeCount: number
  mostCongested: CongestionSegmentView | null
}

export const congestionAreas: { value: 'all' | CongestionArea; label: string }[] = [
  { value: 'all', label: 'All Pune PMRC' },
  { value: 'West IT Corridor', label: 'Hinjawadi – Wakad' },
  { value: 'South Pune', label: 'Swargate – Katraj' },
  { value: 'East Corridor', label: 'Hadapsar – Pune Station' },
  { value: 'Central Core', label: 'Kothrud – Deccan' },
]

export const congestionVehicles = vehicleFilterOptions

// Fictional road-aligned coordinates in Pune. These geometries and values are demonstration data only.
const segments: SegmentDefinition[] = [
  { id: 'SEG-01', name: 'Swargate Junction Approach', area: 'South Pune', coordinates: [[73.8585,18.5018],[73.8595,18.4955],[73.8608,18.4894],[73.863,18.482]], freeFlow: 31.8, baseSpeed: 16.1, vehicles: ['shared_auto','e_rickshaw','minibus'], sampleCount: 284 },
  { id: 'SEG-02', name: 'Katraj Bypass – Satara Road', area: 'South Pune', coordinates: [[73.869,18.451],[73.8655,18.4605],[73.8615,18.4705],[73.86,18.4802]], freeFlow: 33, baseSpeed: 24.4, vehicles: ['shared_auto','minibus','shuttle'], sampleCount: 311 },
  { id: 'SEG-03', name: 'Wakad Flyover – Hinjawadi Road', area: 'West IT Corridor', coordinates: [[73.7635,18.597],[73.756,18.589],[73.747,18.583],[73.737,18.578]], freeFlow: 34, baseSpeed: 16.8, vehicles: ['shared_auto','e_rickshaw','shuttle'], sampleCount: 392 },
  { id: 'SEG-04', name: 'Hadapsar Gadital – Solapur Road', area: 'East Corridor', coordinates: [[73.927,18.501],[73.936,18.501],[73.945,18.5],[73.954,18.498]], freeFlow: 32, baseSpeed: 11.2, vehicles: ['shared_auto','e_rickshaw','minibus'], sampleCount: 428 },
  { id: 'SEG-05', name: 'Kothrud Stand – Paud Road', area: 'Central Core', coordinates: [[73.807,18.507],[73.798,18.51],[73.789,18.513],[73.78,18.516]], freeFlow: 30, baseSpeed: 17.1, vehicles: ['shared_auto','e_rickshaw','minibus','shuttle'], sampleCount: 346 },
  { id: 'SEG-06', name: 'Baner Road – University Circle', area: 'West IT Corridor', coordinates: [[73.824,18.559],[73.817,18.555],[73.81,18.551],[73.802,18.548]], freeFlow: 31.5, baseSpeed: 24.6, vehicles: ['shared_auto','e_rickshaw','shuttle'], sampleCount: 329 },
  { id: 'SEG-07', name: 'Pune Station – Bund Garden Road', area: 'East Corridor', coordinates: [[73.874,18.528],[73.88,18.531],[73.887,18.535],[73.894,18.539]], freeFlow: 28.5, baseSpeed: 15.4, vehicles: ['shared_auto','e_rickshaw','minibus','shuttle'], sampleCount: 405 },
  { id: 'SEG-08', name: 'Deccan – Shivajinagar Connector', area: 'Central Core', coordinates: [[73.849,18.516],[73.846,18.522],[73.843,18.529],[73.84,18.536]], freeFlow: 32.2, baseSpeed: 21.6, vehicles: ['shared_auto','e_rickshaw','minibus'], sampleCount: 371 },
]

const hourlyFactor = (hour: number) => hour >= 8 && hour <= 10 ? .68 : hour >= 17 && hour <= 19 ? .61 : hour >= 11 && hour <= 16 ? .94 : .83
const vehicleFactor: Record<CongestionVehicle, number> = { shared_auto: .95, e_rickshaw: 1.04, minibus: .89, shuttle: 1.08 }

// Deterministic 30-day hourly sample. Mean speeds are derived from generated sample observations.
export const congestionDemoSamples: CongestionSample[] = segments.flatMap(segment =>
  Array.from({ length: 30 }, (_, day) => day).flatMap(day =>
    Array.from({ length: 17 }, (_, index) => index + 6).flatMap(istHour =>
      segment.vehicles.map((vehicleType, vehicleIndex) => {
        const repeatableVariation = 0.94 + ((day * 7 + istHour * 3 + vehicleIndex * 5 + segment.sampleCount) % 13) / 100
        const observedSpeedKmh = Math.max(5, Math.min(segment.freeFlow, segment.baseSpeed * hourlyFactor(istHour) * vehicleFactor[vehicleType] * repeatableVariation))
        return {
          segmentId: segment.id,
          // Keep the sample timestamp in UTC; this converts to the corresponding whole-hour IST slot.
          timestamp: new Date(Date.UTC(2024, 9, day + 1, istHour - 6, 30)).toISOString(),
          vehicleType,
          observedSpeedKmh: Number(observedSpeedKmh.toFixed(2)),
          freeFlowSpeedKmh: segment.freeFlow,
        }
      }),
    ),
  ),
)

export function classifyCongestion(speedRatio: number): CongestionLevel {
  // Mirrors the ML pipeline: severe <0.30, high <0.50, moderate <0.80, otherwise low.
  if (speedRatio < .3) return 'severe'
  if (speedRatio < .5) return 'high'
  if (speedRatio < .8) return 'moderate'
  return 'low'
}

const istDateAndTime = (timestamp: string) => {
  const local = new Date(Date.parse(timestamp) + 330 * 60_000)
  return { date: local.toISOString().slice(0, 10), hour: local.getUTCHours() }
}

export function deriveCongestionView({ area, vehicleTypes, period, time }: {
  area: 'all' | CongestionArea
  vehicleTypes: CongestionVehicle[]
  period: CongestionPeriod
  time: CongestionTime
}): CongestionView {
  const dayCount = Number.parseInt(period, 10)
  const latestLocalDate = congestionDemoSamples.map(sample => istDateAndTime(sample.timestamp).date).sort().at(-1)!
  const cutoffLocalDate = new Date(Date.parse(`${latestLocalDate}T00:00:00Z`) - (dayCount - 1) * 86400000).toISOString().slice(0, 10)
  const segmentById = new Map(segments.map(segment => [segment.id, segment]))
  const observations = congestionDemoSamples.filter(sample => {
    const segment = segmentById.get(sample.segmentId)!
    const inArea = area === 'all' || segment.area === area
    const inVehicle = vehicleTypes.includes(sample.vehicleType)
    const local = istDateAndTime(sample.timestamp)
    const inPeriod = local.date >= cutoffLocalDate && local.date <= latestLocalDate
    const inTime = time === 'all' || time === 'morning' && local.hour >= 8 && local.hour <= 10 || time === 'evening' && local.hour >= 17 && local.hour <= 19
    return inArea && inVehicle && inPeriod && inTime
  })
  const grouped = new Map<string, CongestionSample[]>()
  for (const sample of observations) grouped.set(sample.segmentId, [...(grouped.get(sample.segmentId) ?? []), sample])
  const segmentViews: CongestionSegmentView[] = [...grouped.entries()].map(([id, samples]) => {
    const definition = segmentById.get(id)!
    const meanSpeedKmh = samples.reduce((sum, sample) => sum + sample.observedSpeedKmh, 0) / samples.length
    const freeFlowSpeedKmh = samples.reduce((sum, sample) => sum + sample.freeFlowSpeedKmh, 0) / samples.length
    const speedRatio = meanSpeedKmh / freeFlowSpeedKmh
    return { id, name: definition.name, area: definition.area, coordinates: definition.coordinates, vehicleTypes: [...new Set(samples.map(sample => sample.vehicleType))], meanSpeedKmh, freeFlowSpeedKmh, speedRatio, pingCount: samples.length, congestionLevel: classifyCongestion(speedRatio) }
  }).sort((a, b) => a.speedRatio - b.speedRatio)
  const hourly = Array.from({ length: 17 }, (_, index) => index + 6).map(hour => {
    const values = observations.filter(sample => istDateAndTime(sample.timestamp).hour === hour)
    return { hour, observedSpeed: values.length ? values.reduce((sum, sample) => sum + sample.observedSpeedKmh, 0) / values.length : null, freeFlowSpeed: values.length ? values.reduce((sum, sample) => sum + sample.freeFlowSpeedKmh, 0) / values.length : null, sampleCount: values.length }
  })
  const vehicleRatios = congestionVehicles.map(({ name: vehicleType }) => {
    const values = observations.filter(sample => sample.vehicleType === vehicleType)
    const meanSpeed = values.length ? values.reduce((sum, sample) => sum + sample.observedSpeedKmh, 0) / values.length : null
    const meanFree = values.length ? values.reduce((sum, sample) => sum + sample.freeFlowSpeedKmh, 0) / values.length : null
    return { vehicleType, speedRatio: meanSpeed !== null && meanFree ? meanSpeed / meanFree : null }
  })
  const averageSpeed = observations.length ? observations.reduce((sum, sample) => sum + sample.observedSpeedKmh, 0) / observations.length : null
  const averageRatio = observations.length ? observations.reduce((sum, sample) => sum + sample.observedSpeedKmh / sample.freeFlowSpeedKmh, 0) / observations.length : null
  return {
    segments: segmentViews,
    observations,
    hourly,
    vehicleRatios,
    averageSpeed,
    averageRatio,
    congestedCount: segmentViews.filter(segment => segment.speedRatio < .8).length,
    severeCount: segmentViews.filter(segment => segment.congestionLevel === 'severe').length,
    mostCongested: segmentViews[0] ?? null,
  }
}

export function congestionGeoJson(segmentsToMap: CongestionSegmentView[]): FeatureCollection<LineString, { id: string; name: string; area: string; speed: number; freeFlow: number; speedRatio: number; level: CongestionLevel; sampleCount: number }> {
  return {
    type: 'FeatureCollection',
    features: segmentsToMap.map(segment => ({
      type: 'Feature',
      properties: { id: segment.id, name: segment.name, area: segment.area, speed: segment.meanSpeedKmh, freeFlow: segment.freeFlowSpeedKmh, speedRatio: segment.speedRatio, level: segment.congestionLevel, sampleCount: segment.pingCount },
      geometry: { type: 'LineString', coordinates: segment.coordinates },
    })),
  }
}
