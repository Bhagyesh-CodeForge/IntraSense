import type { VehicleTypeId } from './vehicleTypes'

export type Corridor = {
  name: string
  mode: VehicleTypeId
  demand: string
  congestion: 'Heavy' | 'Moderate' | 'Light'
  stopsDistance: string
  priority: number
}

// Names and values are illustrative examples for the interface only.
export const corridors: Corridor[] = [
  { name: 'Sample Corridor A - Hinjawadi to Shivajinagar', mode: 'shared_auto', demand: '18,400', congestion: 'Heavy', stopsDistance: '16 stops / 11.4 km', priority: 88 },
  { name: 'Sample Corridor B - Swargate to Katraj', mode: 'minibus', demand: '22,100', congestion: 'Moderate', stopsDistance: '12 stops / 8.6 km', priority: 82 },
  { name: 'Sample Corridor C - Pune Station to Hadapsar', mode: 'e_rickshaw', demand: '15,800', congestion: 'Heavy', stopsDistance: '19 stops / 9.8 km', priority: 79 },
  { name: 'Sample Corridor D - Kothrud to Chandani Chowk', mode: 'shared_auto', demand: '12,200', congestion: 'Light', stopsDistance: '9 stops / 6.4 km', priority: 74 },
  { name: 'Sample Corridor E - Baner to Aundh', mode: 'shuttle', demand: '9,600', congestion: 'Moderate', stopsDistance: '8 stops / 5.7 km', priority: 69 },
  { name: 'Sample Corridor F - Kharadi to Viman Nagar', mode: 'minibus', demand: '11,300', congestion: 'Light', stopsDistance: '10 stops / 7.2 km', priority: 63 },
]
