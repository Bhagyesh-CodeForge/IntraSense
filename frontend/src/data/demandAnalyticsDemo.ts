import type { DemandHourlyRecord, DemandPipelineResult } from './demandAnalytics'
import { vehicleTypeConfig, type VehicleTypeId } from './vehicleTypes'

export type DemoAreaId = 'south' | 'west' | 'central' | 'east'
export type DemandDemoRecord = DemandHourlyRecord & { sample_area: DemoAreaId }
export type DemandDemoDataset = Omit<DemandPipelineResult, 'demand_hourly'> & { demand_hourly: DemandDemoRecord[] }

export const demoAreaLabels: Record<DemoAreaId, string> = {
  south: 'South Pune (sample grouping)',
  west: 'West IT Corridor (sample grouping)',
  central: 'Central Core (sample grouping)',
  east: 'East Corridor (sample grouping)',
}

const gridCells: { area: DemoAreaId; grid_lat: number; grid_lon: number; weight: number }[] = [
  { area: 'south', grid_lat: 18.500, grid_lon: 73.850, weight: 1.4 },
  { area: 'south', grid_lat: 18.484, grid_lon: 73.856, weight: 1.2 },
  { area: 'west', grid_lat: 18.590, grid_lon: 73.730, weight: 1.3 },
  { area: 'west', grid_lat: 18.575, grid_lon: 73.755, weight: 1.1 },
  { area: 'central', grid_lat: 18.515, grid_lon: 73.815, weight: 1.0 },
  { area: 'east', grid_lat: 18.525, grid_lon: 73.885, weight: 1.15 },
]

const vehicleWeights: Record<VehicleTypeId, number> = { shared_auto: 1.2, e_rickshaw: 0.9, minibus: 1.05, shuttle: 0.75 }
const eventKinds = [
  { name: 'pickup', weight: 1.2 },
  { name: 'dropoff', weight: 1.08 },
  { name: 'dwell_proxy', weight: 0.64 },
] as const
const demoDays = 30

function hourWeight(hour: number) {
  if (hour >= 7 && hour <= 10) return [1.8, 2.6, 3.4, 3.0][hour - 7]
  if (hour >= 16 && hour <= 20) return [2.4, 3.2, 3.5, 3.0, 2.2][hour - 16]
  if (hour >= 11 && hour <= 15) return 1.35
  if (hour >= 5 && hour <= 6) return 0.85
  return 0.38
}

function buildRows(): DemandDemoRecord[] {
  const rows: DemandDemoRecord[] = []
  const latest = new Date()
  latest.setUTCHours(0, 0, 0, 0)
  for (let dayOffset = demoDays - 1; dayOffset >= 0; dayOffset -= 1) {
    const day = new Date(latest.getTime() - dayOffset * 86400000)
    const weekend = day.getUTCDay() === 0 || day.getUTCDay() === 6
    for (let hour = 0; hour < 24; hour += 1) {
      const weekendShape = weekend ? (hour >= 10 && hour <= 16 ? 1.28 : 0.78) : 1
      for (let cellIndex = 0; cellIndex < gridCells.length; cellIndex += 1) {
        const cell = gridCells[cellIndex]
        for (let vehicleIndex = 0; vehicleIndex < vehicleTypeConfig.length; vehicleIndex += 1) {
          const vehicle = vehicleTypeConfig[vehicleIndex]
          for (let kindIndex = 0; kindIndex < eventKinds.length; kindIndex += 1) {
            const kind = eventKinds[kindIndex]
          const stableDayFactor = 0.92 + ((dayOffset * 7 + hour * 3 + cellIndex * 5 + vehicleIndex * 2 + kindIndex) % 13) * 0.014
          const eventCount = Math.max(1, Math.round(4 * hourWeight(hour) * weekendShape * cell.weight * vehicleWeights[vehicle.id] * kind.weight * stableDayFactor))
            const timestamp = new Date(day)
            timestamp.setUTCHours(hour)
            rows.push({
              hour: timestamp.toISOString(),
              grid_lat: cell.grid_lat,
              grid_lon: cell.grid_lon,
              event_kind: kind.name,
              vehicle_type: vehicle.id,
              event_count: eventCount,
              sample_area: cell.area,
            })
          }
        }
      }
    }
  }
  return rows
}

/** Deterministic, rolling-date fixture. These counts are simulated UI values only. */
let cachedDemo: DemandDemoDataset | null = null

/** Build only when Demand Analytics is opened so other screens pay no fixture-generation cost. */
export function getDemandAnalyticsDemo(): DemandDemoDataset {
  if (!cachedDemo) cachedDemo = {
    metadata: {
      synthetic_prototype: true,
      demand_semantics: 'Synthetic demo event counts for UI demonstration; dwell_proxy is illustrative stop activity, not passenger boarding counts.',
    },
    demand_hourly: buildRows(),
    routes: [],
    trip_route_assignments: [],
    insights: [],
  }
  return cachedDemo
}

export function filterDemoByArea(area: DemoAreaId | 'all'): DemandPipelineResult {
  const dataset = getDemandAnalyticsDemo()
  return {
    ...dataset,
    demand_hourly: area === 'all' ? dataset.demand_hourly : dataset.demand_hourly.filter(record => record.sample_area === area),
  }
}
