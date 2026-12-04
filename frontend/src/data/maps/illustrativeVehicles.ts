import type { FeatureCollection, Point } from 'geojson'

export type IllustrativeVehicleProperties = {
  identifier: string
  vehicleType: string
  sample: true
}

// Synthetic points for map interaction; these are not live vehicle positions.
export const illustrativeVehicles: FeatureCollection<Point, IllustrativeVehicleProperties> = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { identifier: 'DEMO-A17', vehicleType: 'Shared auto', sample: true }, geometry: { type: 'Point', coordinates: [73.813, 18.558] } },
    { type: 'Feature', properties: { identifier: 'DEMO-E04', vehicleType: 'E-rickshaw', sample: true }, geometry: { type: 'Point', coordinates: [73.849, 18.524] } },
    { type: 'Feature', properties: { identifier: 'DEMO-M22', vehicleType: 'Minibus', sample: true }, geometry: { type: 'Point', coordinates: [73.871, 18.548] } },
    { type: 'Feature', properties: { identifier: 'DEMO-S09', vehicleType: 'Shuttle', sample: true }, geometry: { type: 'Point', coordinates: [73.832, 18.505] } },
    { type: 'Feature', properties: { identifier: 'DEMO-A31', vehicleType: 'Shared auto', sample: true }, geometry: { type: 'Point', coordinates: [73.789, 18.578] } },
  ],
}
