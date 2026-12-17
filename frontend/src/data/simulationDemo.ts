import type { FeatureCollection, Point, Polygon } from 'geojson'
import { distanceMeters, syntheticFormalStops, syntheticGapCells, GAP_COVERAGE_THRESHOLD_M, type SyntheticGapCell } from './transitGapDemo'

export const proposedLocations = syntheticGapCells.map(cell => ({ id: cell.id, name: cell.name, center: cell.center, area: cell.area }))
export type SimulationResult = { baselineCovered: SyntheticGapCell[]; simulatedCovered: SyntheticGapCell[]; newlyCovered: SyntheticGapCell[]; remainingGaps: SyntheticGapCell[] }

export function calculateCoverage(proposed: [number, number], radiusMeters: number): SimulationResult {
  const coveredBy = (cell: SyntheticGapCell, points: [number, number][]) => points.some(point => distanceMeters(cell.center, point) <= radiusMeters)
  const baselineCovered = syntheticGapCells.filter(cell => coveredBy(cell, syntheticFormalStops.map(stop => stop.center)))
  const simulatedCovered = syntheticGapCells.filter(cell => coveredBy(cell, [...syntheticFormalStops.map(stop => stop.center), proposed]))
  const baselineIds = new Set(baselineCovered.map(cell => cell.id))
  return { baselineCovered, simulatedCovered, newlyCovered: simulatedCovered.filter(cell => !baselineIds.has(cell.id)), remainingGaps: syntheticGapCells.filter(cell => !simulatedCovered.some(covered => covered.id === cell.id)) }
}

function circle(center: [number, number], radiusMeters: number): Polygon {
  const [lon, lat] = center
  const ring: [number, number][] = []
  for (let step = 0; step <= 48; step++) {
    const angle = step * 2 * Math.PI / 48
    ring.push([lon + radiusMeters * Math.sin(angle) / (111320 * Math.cos(lat * Math.PI / 180)), lat + radiusMeters * Math.cos(angle) / 111320])
  }
  return { type: 'Polygon', coordinates: [ring] }
}

export function simulationLayers(proposed: [number, number], radius: number, result: SimulationResult) {
  const baselineIds = new Set(result.baselineCovered.map(cell => cell.id))
  const simulatedIds = new Set(result.simulatedCovered.map(cell => cell.id))
  const cellFeatures = syntheticGapCells.map(cell => ({ type: 'Feature' as const, properties: { id: cell.id, name: cell.name, events: Object.values(cell.eventsByVehicle).reduce((a, b) => a + (b ?? 0), 0), baseline: baselineIds.has(cell.id), simulated: simulatedIds.has(cell.id), newlyCovered: result.newlyCovered.some(item => item.id === cell.id) }, geometry: { type: 'Point' as const, coordinates: cell.center } }))
  const bufferFeatures = syntheticFormalStops.map(stop => ({ type: 'Feature' as const, properties: { id: stop.id, label: stop.name, kind: 'baseline' }, geometry: circle(stop.center, radius) }))
  bufferFeatures.push({ type: 'Feature' as const, properties: { id: 'proposed-buffer', label: 'Hypothetical feeder stop coverage', kind: 'proposed' }, geometry: circle(proposed, radius) })
  const stops: FeatureCollection<Point> = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { kind: 'proposed' }, geometry: { type: 'Point', coordinates: proposed } }] }
  return { cells: { type: 'FeatureCollection' as const, features: cellFeatures }, buffers: { type: 'FeatureCollection' as const, features: bufferFeatures }, proposed: stops }
}

export { GAP_COVERAGE_THRESHOLD_M }
