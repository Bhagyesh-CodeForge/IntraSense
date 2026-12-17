export const vehicleTypeConfig = [
  { id: 'shared_auto', label: 'Shared Auto', colorToken: 'amber', color: '#d97706' },
  { id: 'e_rickshaw', label: 'E-Rickshaw', colorToken: 'teal', color: '#00685f' },
  { id: 'minibus', label: 'Minibus', colorToken: 'indigo', color: '#4b41e1' },
  { id: 'shuttle', label: 'Shuttle', colorToken: 'violet', color: '#645efb' },
] as const

export type VehicleTypeId = typeof vehicleTypeConfig[number]['id']
export type VehicleColorToken = typeof vehicleTypeConfig[number]['colorToken']

export const vehicleTypeIds = vehicleTypeConfig.map(({ id }) => id) as VehicleTypeId[]
export const vehicleTypeById = Object.fromEntries(vehicleTypeConfig.map(type => [type.id, type])) as Record<VehicleTypeId, typeof vehicleTypeConfig[number]>
export const vehicleFilterOptions = vehicleTypeConfig.map(({ id, colorToken }) => ({ name: id, color: colorToken }))

export function isVehicleTypeId(value: string): value is VehicleTypeId {
  return vehicleTypeIds.includes(value as VehicleTypeId)
}

export function vehicleTypeLabel(id: VehicleTypeId): string {
  return vehicleTypeById[id].label
}

