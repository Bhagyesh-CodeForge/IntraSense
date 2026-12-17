import type { DemandPipelineResult } from './demandAnalytics'
import { getDemandAnalyticsDemo } from './demandAnalyticsDemo'
import { isVehicleTypeId } from './vehicleTypes'

export type DemandAnalyticsSource = {
  kind: 'api' | 'demo'
  pipeline: DemandPipelineResult
  reason: string
}

function isValidDemandPipeline(value: DemandPipelineResult | null | undefined): value is DemandPipelineResult {
  if (!value || !Array.isArray(value.demand_hourly) || value.demand_hourly.length === 0) return false
  return value.demand_hourly.every(row =>
    typeof row.hour === 'string' && Number.isFinite(Date.parse(row.hour)) &&
    Number.isFinite(row.grid_lat) && Number.isFinite(row.grid_lon) &&
    ['pickup', 'dropoff', 'dwell_proxy'].includes(row.event_kind) &&
    isVehicleTypeId(row.vehicle_type) && Number.isFinite(row.event_count) && row.event_count >= 0
  )
}

/** Choose one source only; never append demo fixture records to API records. */
export function selectDemandAnalyticsSource(apiData?: DemandPipelineResult | null): DemandAnalyticsSource {
  if (isValidDemandPipeline(apiData)) {
    return { kind: 'api', pipeline: apiData, reason: 'Using persisted pipeline demand_hourly records.' }
  }
  return {
    kind: 'demo',
    pipeline: getDemandAnalyticsDemo(),
    reason: apiData ? 'API demand data was empty or invalid; showing the isolated synthetic demo fixture.' : 'No persisted demand analytics API data is available; showing the isolated synthetic demo fixture.',
  }
}
