export const commuterVehicleTypes = ['Shared Auto', 'E-rickshaw', 'Minibus', 'Shuttle'] as const
export type CommuterVehicleType = (typeof commuterVehicleTypes)[number]
export type CommuterStop = { id: string; name: string; coordinates: [number, number] }
export type CommuterRoute = {
  id: 'A' | 'B' | 'C'; corridor: string; vehicleType: CommuterVehicleType
  stops: CommuterStop[]; frequency: string; wait: string; active: boolean; color: string
}
export type CommuterVehicle = {
  id: string; routeId: CommuterRoute['id']; type: CommuterVehicleType
  coordinates: [number, number]; status: 'Sample service'; occupancy?: string; arrival?: string
}

const stop = (id: string, name: string, coordinates: [number, number]): CommuterStop => ({ id, name, coordinates })
export const commuterRoutes: CommuterRoute[] = [
  { id: 'A', corridor: 'Pimpri → Akurdi', vehicleType: 'Shared Auto', frequency: '~8–10 min', wait: '~4 min', active: true, color: '#087f73', stops: [
    stop('a1','Pimpri',[73.8067,18.6298]), stop('a2','Vallabh Nagar',[73.8124,18.6213]), stop('a3','Kasarwadi',[73.8214,18.6095]), stop('a4','Phugewadi',[73.8255,18.6004]), stop('a5','Dapodi',[73.8318,18.5951]), stop('a6','Akurdi',[73.7758,18.6507]),
  ] },
  { id: 'B', corridor: 'Nigdi → Chinchwad', vehicleType: 'Minibus', frequency: '~12 min', wait: '~7 min', active: true, color: '#5148c9', stops: [
    stop('b1','Nigdi',[73.7701,18.6515]), stop('b2','Akurdi',[73.7758,18.6507]), stop('b3','Ravet Phata',[73.7777,18.6374]), stop('b4','Pradhikaran',[73.7797,18.6304]), stop('b5','Chinchwad Station',[73.7857,18.6344]), stop('b6','Chinchwad Gaon',[73.7951,18.6292]), stop('b7','Mohan Nagar',[73.8000,18.6260]), stop('b8','Chinchwad',[73.8070,18.6270]),
  ] },
  { id: 'C', corridor: 'Ravet → Pimpri', vehicleType: 'E-rickshaw', frequency: '~15 min', wait: '~11 min', active: false, color: '#b36b16', stops: [
    stop('c1','Ravet',[73.7607,18.6525]), stop('c2','Ravet Phata',[73.7777,18.6374]), stop('c3','Kiwale',[73.7425,18.6500]), stop('c4','Punawale',[73.7620,18.6265]), stop('c5','Tathawade',[73.7420,18.6170]), stop('c6','Thergaon',[73.7640,18.6150]), stop('c7','Pimpri',[73.8067,18.6298]),
  ] },
]

export const commuterVehicles: CommuterVehicle[] = [
  { id: 'DEMO-A01', routeId: 'A', type: 'Shared Auto', coordinates: [73.8181,18.6142], status: 'Sample service', occupancy: '3 / 6 seats', arrival: '~4 min' },
  { id: 'DEMO-A02', routeId: 'A', type: 'E-rickshaw', coordinates: [73.8104,18.6236], status: 'Sample service', occupancy: '2 / 4 seats', arrival: '~6 min' },
  { id: 'DEMO-B01', routeId: 'B', type: 'Minibus', coordinates: [73.7884,18.6330], status: 'Sample service', occupancy: '12 / 20 seats', arrival: '~7 min' },
  { id: 'DEMO-B02', routeId: 'B', type: 'Shuttle', coordinates: [73.7794,18.6411], status: 'Sample service', occupancy: '7 / 12 seats', arrival: '~9 min' },
  { id: 'DEMO-C01', routeId: 'C', type: 'E-rickshaw', coordinates: [73.7752,18.6260], status: 'Sample service', occupancy: '3 / 4 seats', arrival: '~11 min' },
]
