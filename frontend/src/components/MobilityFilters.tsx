import './LiveMobility.css'
import { vehicleTypeLabel, type VehicleColorToken, type VehicleTypeId } from '../data/vehicleTypes'

export type MobilityAreaOption = { value: string; label: string; disabled?: boolean }
export type MobilityVehicleOption = { name: VehicleTypeId; color: VehicleColorToken }

export function MobilityAreaFilter({ id, value, options, onChange }: {
  id: string
  value: string
  options: MobilityAreaOption[]
  onChange: (value: string) => void
}) {
  return <div className="lm-area-filter">
    <label htmlFor={id}>Geographic Area</label>
    <select id={id} value={value} onChange={event => onChange(event.target.value)}>
      {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
    </select>
  </div>
}

export function MobilityVehicleFilter<T extends VehicleTypeId>({ options, selected, onToggle, label = 'Vehicle Type:' }: {
  options: { name: T; color: MobilityVehicleOption['color'] }[]
  selected: T[]
  onToggle: (name: T) => void
  label?: string
}) {
  return <div className="lm-vehicle-filters">
    <span className="lm-filter-label">{label}</span>
    {options.map(({ name, color }) => <button
      type="button"
      key={name}
      aria-pressed={selected.includes(name)}
      className={`lm-filter-pill lm-filter-${color}${selected.includes(name) ? '' : ' lm-filter-disabled'}`}
      onClick={() => onToggle(name)}
    ><i />{vehicleTypeLabel(name)}</button>)}
  </div>
}
