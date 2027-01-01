import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Download,
  FileText,
  Grid2X2,
  Layers3,
  Map,
  MapPinned,
  Menu,
  Route,
  Search,
  Settings,
  TrafficCone,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { kpis } from "./data/dashboard";
import CorridorTable from "./components/CorridorTable";
import MobilityMap from "./components/maps/MobilityMap";
import LiveMobility from "./components/LiveMobility";
import RouteExplorer from "./components/RouteExplorer";
import DemandAnalytics from "./components/DemandAnalytics";
import CongestionAnalysis from "./components/CongestionAnalysis";
import StopExplorer from "./components/StopExplorer";
import TransitGapAnalysis from "./components/TransitGapAnalysis";
import ReportsExport from "./components/ReportsExport";
import Simulation from "./components/Simulation";
import DriverInterface from "./components/DriverInterface";
import CommuterInterface from "./components/commuter/CommuterInterface";
import LandingPage from "./components/LandingPage";
import { fetchNetworkAggregate, type NetworkAggregate } from "./data/networkApi";

type Screen = "overview" | "live-mobility" | "route-explorer" | "demand-analytics" | "congestion-analysis" | "stop-explorer" | "transit-gap-analysis" | "reports-export" | "simulation";

const screenValues: Screen[] = [
  "overview",
  "live-mobility",
  "route-explorer",
  "demand-analytics",
  "congestion-analysis",
  "stop-explorer",
  "transit-gap-analysis",
  "reports-export",
  "simulation",
];

function initialScreen(): Screen {
  const stored = window.sessionStorage.getItem("intrasense.activeScreen");
  return stored && screenValues.includes(stored as Screen)
    ? stored as Screen
    : "overview";
}

const navItems: { label: string; icon: LucideIcon }[] = [
  { label: "Overview", icon: Grid2X2 },
  { label: "Live Mobility", icon: Activity },
  { label: "Route Explorer", icon: Route },
  { label: "Demand Analytics", icon: BarChart3 },
  { label: "Congestion Analysis", icon: TrafficCone },
  { label: "Stop Explorer", icon: MapPinned },
  { label: "Transit Gap Analysis", icon: Layers3 },
  { label: "Reports", icon: FileText },
  { label: "Simulation", icon: Map },
];

function Sidebar({
  open,
  onClose,
  activeScreen,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  activeScreen: Screen;
  onNavigate: (screen: Screen) => void;
}) {
  return (
    <>
      {open && (
        <button
          className="fixed inset-0 z-40 bg-slate-950/35 lg:hidden"
          aria-label="Close navigation"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-slate-200/80 bg-white shadow-sm transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
          <div className="flex items-center gap-2.5">
            <div className="grid size-9 place-items-center rounded-lg bg-teal-700 text-white">
              <Activity size={21} />
            </div>
            <div>
              <div className="font-display text-[15px] font-bold tracking-tight">
                INTRASENSE
              </div>
              <div className="text-[9px] font-semibold tracking-[.15em] text-slate-500">
                URBAN MOBILITY IQ
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3">
          <span className="text-[10px] font-bold tracking-[.09em] text-slate-500">
            PUNE METROPOLITAN TRANSIT
          </span>
          <span className="size-2 rounded-full bg-teal-600" />
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map(({ label, icon: Icon }) => {
            if (label === "Overview" || label === "Live Mobility" || label === "Route Explorer" || label === "Demand Analytics" || label === "Congestion Analysis" || label === "Stop Explorer" || label === "Transit Gap Analysis" || label === "Reports" || label === "Simulation") {
              const screen: Screen = label === "Overview" ? "overview" : label === "Live Mobility" ? "live-mobility" : label === "Route Explorer" ? "route-explorer" : label === "Demand Analytics" ? "demand-analytics" : label === "Congestion Analysis" ? "congestion-analysis" : label === "Stop Explorer" ? "stop-explorer" : label === "Transit Gap Analysis" ? "transit-gap-analysis" : label === "Reports" ? "reports-export" : "simulation";
              const active = activeScreen === screen;
              return (
              <button
                type="button"
                key={label}
                onClick={() => {
                  onNavigate(screen);
                  onClose();
                }}
                aria-current={active ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition ${active ? "bg-teal-700 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"}`}
              >
                <Icon size={18} strokeWidth={1.8} />
                {label}
              </button>
              );
            }
            return (
              <a
                href="#"
                key={label}
                onClick={onClose}
                className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
              >
                <Icon size={18} strokeWidth={1.8} />
                {label}
              </a>
            );
          })}
        </nav>
        <div className="space-y-3 border-t border-slate-100 p-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <span>Demo data feed</span>
              <span className="text-teal-700">Sample</span>
            </div>
            <div className="flex justify-between text-xs text-slate-700">
              <span>GPS nodes (sample)</span>
              <span className="font-mono font-semibold">3,420*</span>
            </div>
          </div>
          <div className="flex items-center justify-between px-1">
            <span className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <span className="size-2 rounded-full bg-teal-500" />
              UI preview
            </span>
            <div className="flex gap-1">
              <button
                aria-label="Settings"
                className="rounded p-2 text-slate-500 hover:bg-slate-100"
              >
                <Settings size={16} />
              </button>
              <button
                aria-label="Help"
                className="rounded p-2 text-slate-500 hover:bg-slate-100"
              >
                <CircleHelp size={16} />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}

function Header({
  activeScreen,
  onMenu,
  search,
  onSearchChange,
}: {
  activeScreen: Screen;
  onMenu: () => void;
  search: string;
  onSearchChange: (value: string) => void;
}) {
  const dataMode = activeScreen === "overview"
    ? "MIXED API / SAMPLE"
    : activeScreen === "route-explorer" || activeScreen === "demand-analytics"
      ? "API + SIMULATED REPLAY"
      : "SAMPLE DATA";
  return (
    <header className="fixed top-0 right-0 z-30 flex h-16 w-full items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 shadow-sm backdrop-blur lg:left-72 lg:w-[calc(100%-18rem)] lg:px-7">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          onClick={onMenu}
          aria-label="Open navigation"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
        >
          <Menu size={20} />
        </button>
        <div className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <MapPinned size={16} className="text-teal-700" />
          <span className="hidden text-xs font-semibold text-slate-800 sm:inline">
            Pune Metropolitan (PMRC)
          </span>
          <span className="text-xs font-semibold text-slate-800 sm:hidden">
            Pune · PMRC
          </span>
          <span className="hidden rounded bg-teal-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-teal-900 md:inline">
            Demo
          </span>
        </div>
        <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 xl:flex">
          <CalendarDays size={15} className="text-slate-500" />
          <span className="font-mono text-[11px] text-slate-700">
            Oct 14 to Oct 20, 2024
          </span>
          <span className="text-[10px] text-slate-500">(Last 7D)</span>
          <ChevronDown size={14} className="text-slate-500" />
        </div>
        <label className="relative hidden max-w-md flex-1 lg:block">
          <Search
            size={16}
            className="absolute left-3 top-2.5 text-slate-400"
          />
          <input
            className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none placeholder:text-slate-400 focus:border-teal-600"
            placeholder="Search routes, corridors, stops..."
            aria-label="Search routes, corridors, and stops"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </label>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        <span className="hidden rounded-md bg-indigo-50 px-2.5 py-1.5 font-mono text-[10px] text-indigo-800 2xl:inline">
          {dataMode}
        </span>
        <button
          aria-label="Notifications (demo)"
          className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100"
        >
          <Bell size={19} />
          <span className="absolute right-1 top-1 size-2 rounded-full bg-rose-500 ring-2 ring-white" />
        </button>
        <span className="h-7 w-px bg-slate-200" />
        <div className="flex items-center gap-2">
          <div className="grid size-8 place-items-center rounded-full bg-teal-100 text-xs font-bold text-teal-900">
            AS
          </div>
          <div className="hidden sm:block">
            <div className="text-xs font-semibold text-slate-800">
              Ananya Sharma
            </div>
            <div className="text-[10px] text-slate-500">Transport Planner</div>
          </div>
        </div>
      </div>
    </header>
  );
}

function PlannerLayout({
  activeScreen,
  onNavigate,
  sidebarOpen,
  onCloseSidebar,
  onOpenSidebar,
  search,
  onSearchChange,
  children,
}: {
  activeScreen: Screen;
  onNavigate: (screen: Screen) => void;
  sidebarOpen: boolean;
  onCloseSidebar: () => void;
  onOpenSidebar: () => void;
  search: string;
  onSearchChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f5f7fb] text-slate-900">
      <Sidebar
        open={sidebarOpen}
        onClose={onCloseSidebar}
        activeScreen={activeScreen}
        onNavigate={onNavigate}
      />
      <Header
        activeScreen={activeScreen}
        onMenu={onOpenSidebar}
        search={search}
        onSearchChange={onSearchChange}
      />
      <main className="min-w-0 px-4 pb-8 pt-20 sm:px-6 lg:ml-72 lg:px-8">
        <div className="mx-auto max-w-[1720px] space-y-6">{children}</div>
      </main>
    </div>
  );
}

function PageHeading() {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span>Mobility Intelligence</span>
          <span>/</span>
          <span>Pune Metropolitan Region</span>
          <span>/</span>
          <span className="font-semibold text-teal-800">
            Urban Mobility Overview
          </span>
        </div>
        <span className="rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-semibold text-amber-800">
          Demonstration data | Not live telemetry
        </span>
      </div>
      <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-end">
        <div className="max-w-3xl">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
            Urban Mobility Overview
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            Explore a sample view of urban travel patterns, informal transit
            corridors, and mobility indicators across Pune metropolitan region.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
            <Download size={15} />
            Export GIS Shapefile
          </button>
          <button className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
            <FileText size={15} />
            Generate PMRDA Briefing
          </button>
          <button className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-800">
            <span className="size-2 rounded-full bg-teal-200" />
            Live Simulation Mode
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-slate-100 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-700">
            <Activity size={21} />
          </div>
          <div>
            <div className="font-display text-sm font-semibold text-slate-900">
              Sample spatial observability preview{" "}
              <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[9px] font-bold uppercase tracking-wider text-slate-600">
                Illustrative
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-5 text-slate-600">
              Example interface data for design review. No connection to vehicle
              GPS or transit feeds.
            </p>
          </div>
        </div>
        <div className="flex gap-5 border-t border-slate-100 pt-3 sm:border-0 sm:pt-0">
          <div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
              Data mode
            </div>
            <div className="font-mono text-xs font-semibold text-teal-800">
              Static sample
            </div>
          </div>
          <div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
              Refresh
            </div>
            <div className="font-mono text-xs font-semibold text-slate-700">
              Not connected
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function KpiCard({ item }: { item: (typeof kpis)[number] }) {
  const Icon = item.icon;
  const color = {
    teal: "text-teal-700 bg-teal-50",
    indigo: "text-indigo-700 bg-indigo-50",
    blue: "text-blue-700 bg-blue-50",
    green: "text-emerald-700 bg-emerald-50",
  }[item.accent];
  return (
    <article className="group relative flex min-h-44 flex-col justify-between overflow-hidden rounded-xl border border-slate-100 bg-white p-5 shadow-sm transition hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[.1em] text-slate-500">
            {item.label}
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-tight text-slate-900">
              {item.value}
            </span>
            <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-800">
              {item.change}
            </span>
          </div>
        </div>
        <div
          className={`grid size-10 shrink-0 place-items-center rounded-lg transition group-hover:scale-105 ${color}`}
        >
          <Icon size={21} />
        </div>
      </div>
      <div className="mt-5 border-t border-slate-100 pt-3 text-[11px] leading-5 text-slate-500">
        {item.detail}
      </div>
    </article>
  );
}

function PlaceholderCard({
  title,
  eyebrow,
  icon: Icon,
  text,
}: {
  title: string;
  eyebrow: string;
  icon: LucideIcon;
  text: string;
}) {
  return (
    <section className="min-h-56 rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[.1em] text-slate-500">
            {eyebrow}
          </div>
          <h2 className="mt-1 font-display text-base font-semibold text-slate-900">
            {title}
          </h2>
        </div>
        <div className="grid size-9 place-items-center rounded-lg bg-slate-50 text-teal-700">
          <Icon size={18} />
        </div>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-500">{text}</p>
      <div className="mt-5 grid h-20 place-items-center rounded-lg border border-dashed border-slate-200 bg-slate-50/80 text-center">
        <span className="rounded-full bg-white px-3 py-1 font-mono text-[9px] uppercase tracking-wider text-slate-500 shadow-sm">
          Visualization placeholder
        </span>
      </div>
    </section>
  );
}

function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeScreen, setActiveScreen] = useState<Screen>(initialScreen);
  const [search, setSearch] = useState("");
  const [completedTripCount, setCompletedTripCount] = useState<number | null>(null);
  const [completedToday, setCompletedToday] = useState<number | null>(null);
  const [lastCompletedAt, setLastCompletedAt] = useState<string | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [networkData, setNetworkData] = useState<NetworkAggregate | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  useEffect(() => {
    window.sessionStorage.setItem("intrasense.activeScreen", activeScreen);
  }, [activeScreen]);
  useEffect(() => {
    const api = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, "");
    const demoKey = (import.meta.env.VITE_DEMO_API_KEY as string | undefined)?.trim();
    if (!api || !demoKey) {
      queueMicrotask(() => setOverviewError(!api ? "VITE_API_BASE_URL is missing" : "VITE_DEMO_API_KEY is missing"));
      return;
    }
    void fetch(`${api}/api/v1/overview`, {
      headers: { "X-InTraSense-Demo-Key": demoKey },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Overview request failed (${response.status})`);
        const data = await response.json() as {
          total_completed_trips?: number;
          completed_today?: number;
          last_completed_trip_at?: string | null;
        };
        if (typeof data.total_completed_trips !== "number") throw new Error("Invalid overview response");
        setCompletedTripCount(data.total_completed_trips);
        setCompletedToday(typeof data.completed_today === "number" ? data.completed_today : null);
        setLastCompletedAt(data.last_completed_trip_at ?? null);
      })
      .catch((reason: unknown) => {
        setCompletedTripCount(null);
        setCompletedToday(null);
        setLastCompletedAt(null);
        setOverviewError(reason instanceof Error ? reason.message : "Overview API request failed");
      });
  }, []);
  useEffect(() => {
    const api = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, "");
    const demoKey = (import.meta.env.VITE_DEMO_API_KEY as string | undefined)?.trim();
    if (!api || !demoKey) {
      queueMicrotask(() => setNetworkError(!api ? "VITE_API_BASE_URL is missing" : "VITE_DEMO_API_KEY is missing"));
      return;
    }
    void fetchNetworkAggregate(api, demoKey)
      .then(setNetworkData)
      .catch((reason: unknown) => setNetworkError(reason instanceof Error ? reason.message : "Network aggregate request failed"));
  }, []);
  const overviewKpis = kpis.map((item, index) =>
    index === 3
      ? {
          ...item,
          label: "Completed Trips",
          value: overviewError ? "!" : completedTripCount === null ? "—" : String(completedTripCount),
          change: overviewError ? "error" : completedTripCount === null ? "pending" : `${completedToday ?? 0} today`,
          detail: overviewError
            ? `API error: ${overviewError}`
            : lastCompletedAt
            ? `Last completed ${new Date(lastCompletedAt).toLocaleString()} · replayed trips are simulated`
            : "Persisted completed trips from backend · replayed trips are simulated",
        }
      : item,
  );
  if (window.location.pathname === "/") {
    return <LandingPage />;
  }
  if (window.location.pathname === "/driver" || window.location.pathname === "/driver/") {
    return <DriverInterface />;
  }
  if (window.location.pathname.startsWith("/commuter")) {
    return <CommuterInterface />;
  }
  return (
    <PlannerLayout
      activeScreen={activeScreen}
      onNavigate={setActiveScreen}
      sidebarOpen={sidebarOpen}
      onCloseSidebar={() => setSidebarOpen(false)}
      onOpenSidebar={() => setSidebarOpen(true)}
      search={search}
      onSearchChange={setSearch}
    >
      {activeScreen === "simulation" ? <Simulation /> : activeScreen === "reports-export" ? <ReportsExport /> : activeScreen === "transit-gap-analysis" ? <TransitGapAnalysis /> : activeScreen === "stop-explorer" ? <StopExplorer /> : activeScreen === "congestion-analysis" ? <CongestionAnalysis /> : activeScreen === "demand-analytics" ? <DemandAnalytics /> : activeScreen === "route-explorer" ? <RouteExplorer /> : activeScreen === "live-mobility" ? (
        <LiveMobility search={search} />
      ) : (
        <>
          <PageHeading />
          <section
            aria-label="Demonstration mobility indicators"
            className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            {overviewKpis.map((item) => (
              <KpiCard key={item.label} item={item} />
            ))}
          </section>
          <MobilityMap
            routes={networkData?.routes ?? []}
            stops={networkData?.stops ?? []}
            loading={!networkData && !networkError}
            error={networkError ?? ""}
          />
          <section className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3">
            <PlaceholderCard
              eyebrow="Demand patterns"
              title="Hourly Demand Distribution"
              icon={BarChart3}
              text="Sample demand versus scheduled-service chart area. Chart data and rendering will be added later."
            />
            <PlaceholderCard
              eyebrow="Fleet composition"
              title="Modal Share Distribution"
              icon={Activity}
              text="Placeholder for a sample fleet composition visualization and legend."
            />
            <PlaceholderCard
              eyebrow="Temporal trends"
              title="Weekday vs Weekend Patterns"
              icon={CalendarDays}
              text="Placeholder for comparative demand indicators across time periods."
            />
          </section>
          <section className="rounded-xl border border-teal-100 bg-gradient-to-r from-teal-50 to-white p-5 shadow-sm sm:p-6">
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-white text-teal-700 shadow-sm">
                <Activity size={20} />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[.1em] text-teal-800">
                  Decision support | Preview
                </div>
                <h2 className="mt-1 font-display text-base font-semibold text-slate-900">
                  AI Mobility Insights
                </h2>
                <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-600">
                  Rule-based insights returned by the persisted network aggregate API.
                </p>
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              {networkError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700" role="alert">
                  API error: {networkError}
                </div>
              ) : networkData?.insights?.length ? networkData.insights.map((insight, index) => (
                <div key={`${index}-${insight}`} className="rounded-lg border border-teal-100/80 bg-white/80 p-3">
                  <div className="text-xs font-semibold text-slate-700">Network insight {index + 1}</div>
                  <div className="mt-2 text-[10px] text-slate-500">{insight}</div>
                </div>
              )) : (
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-500">No insights returned by the API.</div>
              )}
            </div>
          </section>
          <CorridorTable />
          <footer className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-5 py-4 text-[11px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-medium text-slate-700">
              INTRASENSE Pune pilot interface preview
            </span>
            <span>
              Demonstration data only | Live telemetry is not connected
            </span>
          </footer>
        </>
      )}
    </PlannerLayout>
  );
}

export default App;
