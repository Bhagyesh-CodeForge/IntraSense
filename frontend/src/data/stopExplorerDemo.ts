import type { VehicleTypeId } from './vehicleTypes'

export type StopActivity = 'high' | 'moderate' | 'limited'

export type StopExplorerCandidate = {
  id: string
  name: string
  area: string
  coordinates: [number, number]
  eventCount: number
  medianDwellSeconds: number
  vehicleTypes: VehicleTypeId[]
}

// Stable UI-only example based on the ML stop/stop-event output shape.
// Values are synthetic and do not describe verified transit stops.
export const stopExplorerDemo: StopExplorerCandidate[] = [
  { id: 'STOP-0001', name: 'Swargate Junction', area: 'Swargate', coordinates: [73.8581, 18.5018], eventCount: 142, medianDwellSeconds: 318, vehicleTypes: ['shared_auto', 'minibus'] },
  { id: 'STOP-0002', name: 'Market Yard Approach', area: 'Swargate', coordinates: [73.8723, 18.4894], eventCount: 96, medianDwellSeconds: 274, vehicleTypes: ['e_rickshaw'] },
  { id: 'STOP-0003', name: 'Katraj Junction', area: 'Katraj', coordinates: [73.8572, 18.4577], eventCount: 118, medianDwellSeconds: 301, vehicleTypes: ['minibus'] },
  { id: 'STOP-0004', name: 'Hinjawadi Phase 1', area: 'Hinjawadi', coordinates: [73.7376, 18.5913], eventCount: 156, medianDwellSeconds: 342, vehicleTypes: ['shared_auto', 'shuttle'] },
  { id: 'STOP-0005', name: 'Hinjawadi Phase 3', area: 'Hinjawadi', coordinates: [73.6898, 18.5917], eventCount: 129, medianDwellSeconds: 289, vehicleTypes: ['shared_auto', 'minibus'] },
  { id: 'STOP-0006', name: 'Wakad Bridge', area: 'Wakad', coordinates: [73.7654, 18.5971], eventCount: 88, medianDwellSeconds: 246, vehicleTypes: ['shared_auto'] },
  { id: 'STOP-0007', name: 'Kothrud Depot Area', area: 'Kothrud', coordinates: [73.8075, 18.5074], eventCount: 104, medianDwellSeconds: 267, vehicleTypes: ['shared_auto', 'e_rickshaw'] },
  { id: 'STOP-0008', name: 'Paud Road Junction', area: 'Kothrud', coordinates: [73.7972, 18.5104], eventCount: 73, medianDwellSeconds: 221, vehicleTypes: ['shuttle'] },
  { id: 'STOP-0009', name: 'Deccan Gymkhana', area: 'Deccan', coordinates: [73.8411, 18.5164], eventCount: 111, medianDwellSeconds: 286, vehicleTypes: ['shared_auto', 'minibus'] },
  { id: 'STOP-0010', name: 'Pune Station Approach', area: 'Pune Station', coordinates: [73.8743, 18.5289], eventCount: 137, medianDwellSeconds: 326, vehicleTypes: ['e_rickshaw', 'shared_auto'] },
  { id: 'STOP-0011', name: 'Hadapsar Gadital Area', area: 'Hadapsar', coordinates: [73.9261, 18.5018], eventCount: 149, medianDwellSeconds: 334, vehicleTypes: ['e_rickshaw', 'minibus'] },
  { id: 'STOP-0012', name: 'Magarpatta Road', area: 'Hadapsar', coordinates: [73.9208, 18.5149], eventCount: 82, medianDwellSeconds: 238, vehicleTypes: ['shared_auto', 'shuttle'] },
]

export function stopActivity(candidate: StopExplorerCandidate): StopActivity {
  if (candidate.eventCount >= 120) return 'high'
  if (candidate.eventCount >= 85) return 'moderate'
  return 'limited'
}

export function formatDwell(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  return `${minutes} min`
}
