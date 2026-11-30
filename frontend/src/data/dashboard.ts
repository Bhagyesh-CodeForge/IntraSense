import type { LucideIcon } from 'lucide-react'
import { Activity, MapPinned, Route, Users } from 'lucide-react'

export type Kpi = {
  label: string
  value: string
  change: string
  detail: string
  icon: LucideIcon
  accent: 'teal' | 'indigo' | 'blue' | 'green'
}

// Illustrative values for layout review only. They are not operational telemetry.
export const kpis: Kpi[] = [
  { label: 'Active Tracked Vehicles', value: '3,420', change: '+8.4%', detail: 'Demo value  |  Shared Auto, e-rickshaw & shuttle', icon: Activity, accent: 'teal' },
  { label: 'Discovered Corridors', value: '142', change: '+12', detail: 'Demo value  |  84 arterial, 58 feeder', icon: Route, accent: 'indigo' },
  { label: 'Stop Clusters', value: '864', change: '+38', detail: 'Demo value  |  Sample cluster count', icon: MapPinned, accent: 'blue' },
  { label: 'Passenger Trips', value: '284.5k', change: '+15.2%', detail: 'Demo value  |  Illustrative weekly estimate', icon: Users, accent: 'green' },
]
