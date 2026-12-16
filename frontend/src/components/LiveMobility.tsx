import { useState } from 'react'
import { Activity } from 'lucide-react'
import LiveMobilityMap from './LiveMobilityMap'
import { sampleVehicleDetails, type Area, type VehicleType } from '../data/maps/liveMobilitySamples'
import './LiveMobility.css'

const vehicleTypes: { name: VehicleType; color: string }[] = [
  { name: 'Shared auto', color: 'slate' },
  { name: 'E-rickshaw', color: 'teal' },
  { name: 'Minibus', color: 'indigo' },
  { name: 'Shuttle', color: 'violet' },
]

const areaLabels: Record<Area, string> = {
  all: 'All Pune PMRC',
  hinjawadi: 'Hinjawadi-Wakad',
  swargate: 'Swargate-Katraj',
  hadapsar: 'Hadapsar-Pune Stn',
}

export default function LiveMobility({ search }: { search: string }) {
  const [area, setArea] = useState<Area>('all')
  const [enabledTypes, setEnabledTypes] = useState<VehicleType[]>(vehicleTypes.map(({ name }) => name))
  const [selectedVehicle, setSelectedVehicle] = useState('DEMO-A17')

  const toggleType = (type: VehicleType) => {
    setEnabledTypes(current => current.includes(type) ? current.filter(item => item !== type) : [...current, type])
  }

  return <div className="live-mobility">
    <div className="lm-main">
        <section className="lm-page-heading">
          <div>
            <div className="lm-title-line"><h1>Live Mobility</h1><span className="lm-sample-badge"><Activity size={14} />Sample Telemetry Data</span></div>
            <p>Illustrative anonymised paratransit fleet telemetry and sample trip activity.</p>
          </div>
          <div className="lm-data-status">
            <span className="lm-sample-time">Illustrative sample</span>
            <span className="lm-interval"><i />Sample values · Not live telemetry</span>
          </div>
        </section>

        <section className="lm-filter-bar" aria-label="Sample vehicle filters">
          <div className="lm-area-filter">
            <label htmlFor="lm-area">Geographic Area</label>
            <select id="lm-area" value={area} onChange={event => setArea(event.target.value as Area)}>
              {Object.entries(areaLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="lm-vehicle-filters">
            <span className="lm-filter-label">Vehicle Type:</span>
            {vehicleTypes.map(({ name, color }) => <button
              type="button"
              key={name}
              aria-pressed={enabledTypes.includes(name)}
              className={`lm-filter-pill lm-filter-${color}${enabledTypes.includes(name) ? '' : ' lm-filter-disabled'}`}
              onClick={() => toggleType(name)}
            ><i />{name}</button>)}
          </div>
        </section>

        <section className="lm-map-layout" aria-label="Illustrative map and selected sample vehicle">
          <LiveMobilityMap
            area={area}
            enabledTypes={enabledTypes}
            search={search}
            selectedVehicle={selectedVehicle}
            onSelectVehicle={setSelectedVehicle}
          />
          <VehicleDetails selectedVehicle={selectedVehicle} />
        </section>
    </div>
  </div>
}

function VehicleDetails({ selectedVehicle }: { selectedVehicle: string }) {
  const details = sampleVehicleDetails[selectedVehicle]

  return <aside className="lm-vehicle-panel">
    <div>
      <div className="lm-panel-heading">
        <div><span className="lm-eyebrow">Selected Vehicle Telemetry (Sample)</span><h2>{details ? selectedVehicle : 'No matching vehicles'}</h2></div>
        <span className="lm-panel-icon"><Activity size={18} /></span>
      </div>
      {details ? <div className="lm-vehicle-fields">
        <div><span className="lm-eyebrow">Vehicle Type</span><strong>{details.type}</strong></div>
        <div><span className="lm-eyebrow">Current Approximate Location</span><span>{details.location}</span></div>
        <div className="lm-stats">
          <div><span className="lm-eyebrow">Speed (Sample)</span><strong>{details.speed}</strong></div>
          <div><span className="lm-eyebrow">Sample Timestamp</span><span>{details.updated}</span></div>
        </div>
        <div><span className="lm-eyebrow">Associated Trip Status</span><span className="lm-trip-status"><i />{details.status}</span></div>
      </div> : <p className="lm-no-vehicles">Adjust the filters to show an illustrative sample vehicle.</p>}
    </div>
    <div className="lm-privacy-note"><span>✓</span><span>Illustrative sample data · No PII</span></div>
  </aside>
}

