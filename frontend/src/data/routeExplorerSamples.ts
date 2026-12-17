import type { Feature, FeatureCollection, LineString } from 'geojson'
import type { VehicleTypeId } from './vehicleTypes'

export type CandidateRoute = {
  id: string
  name: string
  area: string
  trips: number
  stopCount: number
  vehicles: VehicleTypeId[]
  lengthKm: number
  color: string
  coordinates: [number, number][]
  stops: { name: string; distance: string; coordinates: [number, number] }[]
}

export const candidateRoutes: CandidateRoute[] = [
  { id: 'PC-01', name: 'Swargate–Katraj', area: 'South Pune', trips: 22100, stopCount: 12, vehicles: ['minibus', 'shared_auto'], lengthKm: 8.4, color: '#0f8b7d', coordinates: [[73.856,18.501],[73.852,18.493],[73.849,18.483],[73.851,18.473],[73.858,18.462]], stops: [{name:'Swargate',distance:'0.0 km',coordinates:[73.856,18.501]},{name:'Padmavati',distance:'2.1 km',coordinates:[73.851,18.488]},{name:'Balaji Nagar',distance:'4.4 km',coordinates:[73.849,18.479]},{name:'Bharati Vidyapeeth',distance:'6.3 km',coordinates:[73.853,18.469]},{name:'Katraj',distance:'8.4 km',coordinates:[73.858,18.462]}] },
  { id: 'PC-04', name: 'Hinjawadi Phase 3–Wakad', area: 'West IT Corridor', trips: 18400, stopCount: 16, vehicles: ['shared_auto'], lengthKm: 10.2, color: '#5550d9', coordinates: [[73.689,18.591],[73.708,18.587],[73.726,18.581],[73.744,18.573],[73.765,18.597]], stops: [{name:'Hinjawadi Phase 3',distance:'0.0 km',coordinates:[73.689,18.591]},{name:'Maan',distance:'2.6 km',coordinates:[73.708,18.587]},{name:'Hinjawadi Bridge',distance:'5.1 km',coordinates:[73.726,18.581]},{name:'Bhumkar Chowk',distance:'7.8 km',coordinates:[73.744,18.573]},{name:'Wakad',distance:'10.2 km',coordinates:[73.765,18.597]}] },
  { id: 'PC-09', name: 'Kothrud–Deccan', area: 'Central Core', trips: 14200, stopCount: 11, vehicles: ['shared_auto', 'e_rickshaw'], lengthKm: 7.1, color: '#d17a20', coordinates: [[73.801,18.507],[73.812,18.512],[73.824,18.516],[73.837,18.519],[73.851,18.519]], stops: [{name:'Kothrud Depot',distance:'0.0 km',coordinates:[73.801,18.507]},{name:'Karve Statue',distance:'1.8 km',coordinates:[73.812,18.512]},{name:'Nal Stop',distance:'3.5 km',coordinates:[73.824,18.516]},{name:'Garware College',distance:'5.3 km',coordinates:[73.837,18.519]},{name:'Deccan Gymkhana',distance:'7.1 km',coordinates:[73.851,18.519]}] },
  // The old fixture used an unmapped "Auto" label. Keep this route's supported vehicle observation without guessing the second category.
  { id: 'PC-07', name: 'Pune Station–Hadapsar', area: 'East Corridor', trips: 15800, stopCount: 19, vehicles: ['e_rickshaw'], lengthKm: 9.6, color: '#2979a5', coordinates: [[73.874,18.528],[73.884,18.522],[73.896,18.516],[73.908,18.512],[73.923,18.503]], stops: [{name:'Pune Station',distance:'0.0 km',coordinates:[73.874,18.528]},{name:'Bund Garden',distance:'2.0 km',coordinates:[73.884,18.522]},{name:'Camp',distance:'4.1 km',coordinates:[73.896,18.516]},{name:'Race Course',distance:'6.6 km',coordinates:[73.908,18.512]},{name:'Hadapsar',distance:'9.6 km',coordinates:[73.923,18.503]}] },
]

export function candidateGeoJson(routes: CandidateRoute[]): FeatureCollection<LineString> {
  return { type: 'FeatureCollection', features: routes.map(route => ({ type: 'Feature', properties: { routeId: route.id, corridor: route.name, color: route.color, dataset: 'synthetic illustrative sample', validated: false, sampleTrips: route.trips, candidateStopClusters: route.stopCount }, geometry: { type: 'LineString', coordinates: route.coordinates } } as Feature<LineString>)) }
}
