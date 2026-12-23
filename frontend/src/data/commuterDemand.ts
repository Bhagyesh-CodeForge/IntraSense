import type { CommuterRoute } from './commuter'

export type DemandHour = { hour: number; load: number }
export type RouteDemand = { routeId: CommuterRoute['id']; hourly: DemandHour[] }

const hours = (loads: number[]): DemandHour[] => loads.map((load, index) => ({ hour: index + 6, load }))

// Synthetic illustrative demand indexes (0–100); these are not measured ridership.
export const commuterDemand: Record<CommuterRoute['id'], RouteDemand> = {
  A: { routeId: 'A', hourly: hours([28,54,88,94,72,34,32,45,48,52,64,86,96,90,76,46,24]) },
  B: { routeId: 'B', hourly: hours([20,48,76,83,66,49,42,38,43,55,72,91,95,84,63,39,22]) },
  C: { routeId: 'C', hourly: hours([24,42,61,68,54,39,48,62,71,58,46,52,73,89,82,51,27]) },
}
