import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { corridors } from '../data/corridors'
import { vehicleTypeLabel, type VehicleTypeId } from '../data/vehicleTypes'

const pageSize = 4
const congestionStyle = {
  Heavy: 'bg-rose-50 text-rose-700',
  Moderate: 'bg-amber-50 text-amber-700',
  Light: 'bg-emerald-50 text-emerald-700',
}
const modeStyle: Record<VehicleTypeId, string> = {
  shared_auto: 'bg-amber-50 text-amber-800',
  e_rickshaw: 'bg-teal-50 text-teal-800',
  minibus: 'bg-indigo-50 text-indigo-800',
  shuttle: 'bg-violet-50 text-violet-800',
}

export default function CorridorTable() {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const filtered = useMemo(() => corridors.filter(row =>
    `${row.name} ${vehicleTypeLabel(row.mode)} ${row.congestion}`.toLowerCase().includes(query.trim().toLowerCase()),
  ), [query])
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const visibleRows = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

  function updateQuery(value: string) {
    setQuery(value)
    setPage(0)
  }

  return <section className="min-w-0 overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
    <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div><div className="text-[10px] font-bold uppercase tracking-[.1em] text-slate-500">Illustrative samples</div><h2 className="mt-1 font-display text-base font-semibold text-slate-900">Corridor Activity</h2><p className="mt-1 text-xs text-slate-500">Example records for layout review; values are not measured Pune statistics.</p></div>
      <label className="relative block w-full sm:max-w-xs"><Search size={15} className="absolute left-3 top-2.5 text-slate-400"/><input value={query} onChange={event => updateQuery(event.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none placeholder:text-slate-400 focus:border-teal-600" placeholder="Filter corridors or vehicle mode" aria-label="Filter corridors"/></label>
    </div>
    <div className="max-w-full overflow-x-auto">
      <table className="w-full min-w-[900px] border-collapse text-left">
        <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr>{['Corridor', 'Vehicle Mode', 'Passenger Demand', 'Congestion Level', 'Stops / Distance', 'Priority Score', 'Actions'].map(label => <th key={label} className="whitespace-nowrap px-4 py-3">{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{visibleRows.map(row => <tr key={row.name} className="transition hover:bg-slate-50/70">
          <td className="px-4 py-3"><div className="max-w-[270px] whitespace-normal text-xs font-semibold leading-5 text-slate-800">{row.name}</div></td>
          <td className="px-4 py-3"><span className={`whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold ${modeStyle[row.mode]}`}>{vehicleTypeLabel(row.mode)}</span></td>
          <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">{row.demand}<span className="ml-1 text-[9px] font-normal text-slate-400">sample</span></td>
          <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${congestionStyle[row.congestion]}`}>{row.congestion}</span></td>
          <td className="whitespace-nowrap px-4 py-3 font-mono text-[10px] text-slate-600">{row.stopsDistance}</td>
          <td className="px-4 py-3"><span className="font-mono text-xs font-bold text-teal-800">{row.priority}</span><span className="ml-1 text-[9px] text-slate-400">/ 100</span></td>
          <td className="px-4 py-3"><button className="whitespace-nowrap rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 hover:border-teal-300 hover:text-teal-800" aria-label={`View ${row.name} sample`}>View sample</button></td>
        </tr>)}{visibleRows.length === 0 && <tr><td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-500">No sample corridors match that search.</td></tr>}</tbody>
      </table>
    </div>
    <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><span>Showing {filtered.length === 0 ? 0 : currentPage * pageSize + 1}-{Math.min((currentPage + 1) * pageSize, filtered.length)} of {filtered.length} illustrative records</span><div className="flex items-center gap-2"><button onClick={() => setPage(Math.max(0, currentPage - 1))} disabled={currentPage === 0} className="rounded-md border border-slate-200 bg-white p-1.5 disabled:opacity-40" aria-label="Previous page"><ChevronLeft size={15}/></button><span className="font-mono text-[10px]">Page {currentPage + 1} of {pageCount}</span><button onClick={() => setPage(Math.min(pageCount - 1, currentPage + 1))} disabled={currentPage >= pageCount - 1} className="rounded-md border border-slate-200 bg-white p-1.5 disabled:opacity-40" aria-label="Next page"><ChevronRight size={15}/></button></div></div>
  </section>
}
