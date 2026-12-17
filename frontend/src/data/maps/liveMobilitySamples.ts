import type { VehicleTypeId } from '../vehicleTypes'

export type VehicleType = VehicleTypeId
export type Area = 'all' | 'hinjawadi' | 'swargate' | 'hadapsar'

export const sampleVehicleDetails: Record<string, { type: VehicleType; location: string; speed: string; updated: string; status: string }> = {
  'DEMO-A17': { type: 'shared_auto', location: 'Wakad Flyover — Hinjawadi Rd', speed: '21.4 km/h', updated: '14:22:08 IST', status: 'In-Service (Sample corridor #04)' },
  'DEMO-E04': { type: 'e_rickshaw', location: 'Shivajinagar Metro Gate 2', speed: '14.8 km/h', updated: '14:22:06 IST', status: 'In-Service (Sample corridor #11)' },
  'DEMO-M22': { type: 'minibus', location: 'Pune Station — Hadapsar BRT', speed: '24.2 km/h', updated: '14:22:05 IST', status: 'In-Service (Sample corridor #02)' },
  'DEMO-S09': { type: 'shuttle', location: 'Hinjawadi Phase II — Wakad', speed: '26.0 km/h', updated: '14:22:07 IST', status: 'In-Service (Sample corridor #08)' },
  'DEMO-A31': { type: 'shared_auto', location: 'Swargate — Katraj Rd', speed: '18.5 km/h', updated: '14:22:04 IST', status: 'In-Service (Sample corridor #19)' },
}
