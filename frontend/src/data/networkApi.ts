export type NetworkRoute = {
  route_id?: string
  trip_count?: number
  vehicle_types?: string[]
  centerline?: number[][] 
}

export type NetworkStop = {
  stop_candidate_id?: string
  lat?: number
  lon?: number
  event_count?: number
  median_dwell_seconds?: number
}

export type NetworkCongestion = {
  road_segment_id?: string
  lat?: number
  lon?: number
  ping_count?: number
  mean_speed_kmh?: number
  free_flow_speed_kmh?: number
  speed_ratio?: number
  congestion_level?: string
}

export type NetworkGap = {
  lat?: number
  lon?: number
  grid_lat?: number
  grid_lon?: number
  gap_flag?: boolean
  gap_note?: string
  event_count?: number
  nearest_formal_stop_m?: number
}

export type NetworkAggregate = {
  completed_trip_count?: number
  routes?: NetworkRoute[]
  stops?: NetworkStop[]
  congestion_segments?: NetworkCongestion[]
  gap_analysis?: NetworkGap[]
  insights?: string[]
}

export async function fetchNetworkAggregate(api: string, demoKey: string): Promise<NetworkAggregate> {
  const response = await fetch(`${api}/api/v1/network/aggregate`, {
    headers: { "X-InTraSense-Demo-Key": demoKey },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string } | null
    throw new Error(body?.detail || `Network aggregate request failed (${response.status})`)
  }
  return await response.json() as NetworkAggregate
}
