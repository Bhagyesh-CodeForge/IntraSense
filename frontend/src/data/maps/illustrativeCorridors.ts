import type { FeatureCollection, LineString } from 'geojson'

// Synthetic demonstration geometry only; it does not represent surveyed routes.
export const illustrativeCorridors: FeatureCollection<LineString, { name: string; sample: true }> = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Sample corridor A', sample: true }, geometry: { type: 'LineString', coordinates: [[73.765, 18.592], [73.788, 18.574], [73.811, 18.558], [73.833, 18.548]] } },
    { type: 'Feature', properties: { name: 'Sample corridor B', sample: true }, geometry: { type: 'LineString', coordinates: [[73.833, 18.548], [73.846, 18.528], [73.857, 18.508], [73.875, 18.487]] } },
    { type: 'Feature', properties: { name: 'Sample corridor C', sample: true }, geometry: { type: 'LineString', coordinates: [[73.804, 18.489], [73.821, 18.507], [73.846, 18.528], [73.868, 18.548], [73.893, 18.562]] } },
  ],
}
