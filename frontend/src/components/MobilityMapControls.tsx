import { Layers, LocateFixed, Minus, Plus } from 'lucide-react'

export default function MobilityMapControls({ onZoomIn, onZoomOut, onReset, onToggle, togglePressed, toggleLabel }: {
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
  onToggle: () => void
  togglePressed: boolean
  toggleLabel: string
}) {
  return <div className="lm-map-controls" aria-label="Map controls">
    <button type="button" onClick={onZoomIn} aria-label="Zoom in"><Plus size={18} /></button>
    <button type="button" onClick={onZoomOut} aria-label="Zoom out"><Minus size={18} /></button>
    <button type="button" onClick={onReset} aria-label="Recenter map"><LocateFixed size={17} /></button>
    <button type="button" onClick={onToggle} aria-pressed={togglePressed} aria-label={toggleLabel}><Layers size={17} /></button>
  </div>
}
