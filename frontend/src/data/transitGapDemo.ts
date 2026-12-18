import type { Feature, FeatureCollection, Polygon, Point } from 'geojson'
import { vehicleTypeConfig, type VehicleTypeId } from './vehicleTypes'

export type GapAreaId = 'west' | 'south' | 'central' | 'east' | 'southeast'
export type CoverageStatus = 'covered' | 'gap'
export const GAP_COVERAGE_THRESHOLD_M = 500

export type SyntheticGapCell = {
  id: string
  name: string
  areaId: GapAreaId
  area: string
  center: [number, number]
  eventsByVehicle: Partial<Record<VehicleTypeId, number>>
}

export type SyntheticFormalStop = {
  id: string
  name: string
  center: [number, number]
}

export const gapAreaLabels: Record<GapAreaId, string> = {
  west: 'Hinjawadi–Wakad',
  south: 'Katraj South',
  central: 'Kothrud–Deccan',
  east: 'Kharadi–Wagholi',
  southeast: 'Kondhwa–Undri',
}

// Coordinates and counts are deterministic UI-only sample values. Stop points
// below are illustrative coverage proxies, not verified PMPML/Metro locations.
export const syntheticGapCells: SyntheticGapCell[] = [
  { id: 'GAP-01', name: 'Hinjawadi Phase 3 Fringe', areaId: 'west', area: 'Hinjawadi–Wakad', center: [73.6898, 18.5917], eventsByVehicle: { shared_auto: 820, minibus: 280, shuttle: 190 } },
  { id: 'GAP-02', name: 'Wakad Peripheral Grid', areaId: 'west', area: 'Hinjawadi–Wakad', center: [73.7654, 18.5971], eventsByVehicle: { shared_auto: 720, e_rickshaw: 260 } },
  { id: 'GAP-03', name: 'Katraj South Fringe', areaId: 'south', area: 'Katraj South', center: [73.8572, 18.4577], eventsByVehicle: { minibus: 680, shared_auto: 310 } },
  { id: 'GAP-04', name: 'Swargate Sample Grid', areaId: 'south', area: 'Katraj South', center: [73.8581, 18.5018], eventsByVehicle: { shared_auto: 570, minibus: 220, e_rickshaw: 110 } },
  { id: 'GAP-05', name: 'Kothrud West Grid', areaId: 'central', area: 'Kothrud–Deccan', center: [73.7972, 18.5104], eventsByVehicle: { e_rickshaw: 620, shared_auto: 250, shuttle: 150 } },
  { id: 'GAP-06', name: 'Deccan Sample Grid', areaId: 'central', area: 'Kothrud–Deccan', center: [73.8411, 18.5164], eventsByVehicle: { shared_auto: 480, minibus: 180 } },
  { id: 'GAP-07', name: 'Kharadi East Fringe', areaId: 'east', area: 'Kharadi–Wagholi', center: [73.9820, 18.5820], eventsByVehicle: { e_rickshaw: 760, shared_auto: 280, shuttle: 140 } },
  { id: 'GAP-08', name: 'Hadapsar Sample Grid', areaId: 'east', area: 'Kharadi–Wagholi', center: [73.9261, 18.5018], eventsByVehicle: { e_rickshaw: 520, minibus: 210, shared_auto: 120 } },
  { id: 'GAP-09', name: 'Kondhwa–Undri Fringe', areaId: 'southeast', area: 'Kondhwa–Undri', center: [73.8990, 18.4660], eventsByVehicle: { shared_auto: 690, e_rickshaw: 240, minibus: 170 } },
]

export const syntheticFormalStops: SyntheticFormalStop[] = [
  { id: 'SYN-STOP-01', name: 'Illustrative Coverage Point 01', center: [73.6984, 18.5918] },
  { id: 'SYN-STOP-02', name: 'Illustrative Coverage Point 02', center: [73.7732, 18.5970] },
  { id: 'SYN-STOP-03', name: 'Illustrative Coverage Point 03', center: [73.8657, 18.4579] },
  { id: 'SYN-STOP-04', name: 'Illustrative Coverage Point 04', center: [73.8666, 18.5017] },
  { id: 'SYN-STOP-05', name: 'Illustrative Coverage Point 05', center: [73.8060, 18.5105] },
  { id: 'SYN-STOP-06', name: 'Illustrative Coverage Point 06', center: [73.8488, 18.5163] },
  { id: 'SYN-STOP-07', name: 'Illustrative Coverage Point 07', center: [73.9750, 18.5800] },
  { id: 'SYN-STOP-08', name: 'Illustrative Coverage Point 08', center: [73.9345, 18.5017] },
  { id: 'SYN-STOP-09', name: 'Illustrative Coverage Point 09', center: [73.8910, 18.4660] },
]

export type GapView = SyntheticGapCell & {
  eventCount: number
  vehicleTypes: VehicleTypeId[]
  nearestStop: SyntheticFormalStop
  nearestDistanceM: number
  status: CoverageStatus
  priority: 'High' | 'Medium' | 'Low'
}

export function distanceMeters(a: [number, number], b: [number, number]): number {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const [lonA, latA] = a.map(radians)
  const [lonB, latB] = b.map(radians)
  const deltaLat = latB - latA, deltaLon = lonB - lonA
  const haversine = Math.sin(deltaLat / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin(deltaLon / 2) ** 2
  return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
}

export function deriveGapViews(vehicleTypes: VehicleTypeId[]): GapView[] {
  return syntheticGapCells.map(cell => {
    const nearestStop = syntheticFormalStops.reduce((nearest, candidate) => distanceMeters(cell.center, candidate.center) < distanceMeters(cell.center, nearest.center) ? candidate : nearest)
    const exactNearestDistanceM = distanceMeters(cell.center, nearestStop.center)
    const nearestDistanceM = Math.ceil(exactNearestDistanceM)
    const selectedTypes = vehicleTypeConfig.map(({ id }) => id).filter(id => vehicleTypes.includes(id) && cell.eventsByVehicle[id] !== undefined)
    const eventCount = selectedTypes.reduce((sum, type) => sum + (cell.eventsByVehicle[type] ?? 0), 0)
    const status: CoverageStatus = exactNearestDistanceM > GAP_COVERAGE_THRESHOLD_M ? 'gap' : 'covered'
    const priority = status === 'covered' ? 'Low' : eventCount >= 850 ? 'High' : eventCount >= 500 ? 'Medium' : 'Low'
    return { ...cell, eventCount, vehicleTypes: selectedTypes, nearestStop, nearestDistanceM, status, priority }
  })
}

/** Candidate gap dataset: every returned cell is strictly beyond the configured buffer. */
export function deriveGapCandidates(vehicleTypes: VehicleTypeId[]): GapView[] {
  return deriveGapViews(vehicleTypes).filter(zone => zone.eventCount > 0 && zone.status === 'gap' && zone.nearestDistanceM > GAP_COVERAGE_THRESHOLD_M)
}

/** Shared screen-level filter for the same gap-candidate records. */
export function filterGapCandidates(candidates: GapView[], options: { areaId?: GapAreaId; priority?: GapView['priority'] | 'all' } = {}): GapView[] {
  return candidates.filter(candidate =>
    (!options.areaId || candidate.areaId === options.areaId) &&
    (!options.priority || options.priority === 'all' || candidate.priority === options.priority)
  )
}

function circlePolygon(center: [number, number], radiusMeters = GAP_COVERAGE_THRESHOLD_M): Polygon {
  const [longitude, latitude] = center
  const coordinates: [number, number][] = []
  for (let step = 0; step <= 48; step += 1) {
    const angle = step * 2 * Math.PI / 48
    const north = radiusMeters * Math.cos(angle)
    const east = radiusMeters * Math.sin(angle)
    const lat = latitude + north / 111320
    const lon = longitude + east / (111320 * Math.cos(latitude * Math.PI / 180))
    coordinates.push([lon, lat])
  }
  return { type: 'Polygon', coordinates: [coordinates] }
}

function cellPolygon(center: [number, number], sideMeters = 360): Polygon {
  const [longitude, latitude] = center
  const dLat = sideMeters / 2 / 111320
  const dLon = sideMeters / 2 / (111320 * Math.cos(latitude * Math.PI / 180))
  return { type: 'Polygon', coordinates: [[[longitude - dLon, latitude - dLat], [longitude + dLon, latitude - dLat], [longitude + dLon, latitude + dLat], [longitude - dLon, latitude + dLat], [longitude - dLon, latitude - dLat]]] }
}

export function coverageGeoJson(stops: SyntheticFormalStop[]): FeatureCollection<Polygon> {
  return { type: 'FeatureCollection', features: stops.map(stop => ({ type: 'Feature', properties: { id: stop.id, name: stop.name, radiusMeters: GAP_COVERAGE_THRESHOLD_M, synthetic: true }, geometry: circlePolygon(stop.center, GAP_COVERAGE_THRESHOLD_M) } as Feature<Polygon>)) }
}

export function stopPointGeoJson(stops: SyntheticFormalStop[]): FeatureCollection<Point> {
  return { type: 'FeatureCollection', features: stops.map(stop => ({ type: 'Feature', properties: { id: stop.id, name: stop.name, synthetic: true }, geometry: { type: 'Point', coordinates: stop.center } } as Feature<Point>)) }
}

export function gapCellGeoJson(zones: GapView[]): FeatureCollection<Polygon> {
  return { type: 'FeatureCollection', features: zones.filter(zone => zone.status === 'gap' && zone.nearestDistanceM > GAP_COVERAGE_THRESHOLD_M).map(zone => ({ type: 'Feature', properties: { id: zone.id, name: zone.name, area: zone.area, eventCount: zone.eventCount, status: zone.status, priority: zone.priority, nearestStop: zone.nearestStop.name, nearestDistanceM: zone.nearestDistanceM, vehicleTypes: zone.vehicleTypes.join(', ') }, geometry: cellPolygon(zone.center) } as Feature<Polygon>)) }
}

/** All sample activity cells, including covered cells, for the map classification layer. */
export function activityCellGeoJson(zones: GapView[]): FeatureCollection<Polygon> {
  return { type: 'FeatureCollection', features: zones.filter(zone => zone.eventCount > 0).map(zone => ({ type: 'Feature', properties: { id: zone.id, name: zone.name, area: zone.area, eventCount: zone.eventCount, status: zone.status, priority: zone.priority, nearestStop: zone.nearestStop.name, nearestDistanceM: zone.nearestDistanceM, vehicleTypes: zone.vehicleTypes.join(', ') }, geometry: cellPolygon(zone.center) } as Feature<Polygon>)) }
}
