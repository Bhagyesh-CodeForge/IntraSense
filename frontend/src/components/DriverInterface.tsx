import { useEffect, useState } from "react";
import { ArrowLeft, Bus, CheckCircle2, ChevronRight, CircleHelp, Compass, LockKeyhole, MapPin, Play, Radio, Route, ShieldCheck, TrainFront } from "lucide-react";
import { isVehicleTypeId, vehicleTypeConfig, type VehicleTypeId } from "../data/vehicleTypes";
import "./DriverInterface.css";

const CONSENT_KEY = "intrasense.driver.consent.v1";
const VEHICLE_KEY = "intrasense.driver.vehicle.v1";
type Occupancy = "empty" | "half" | "full" | null;
type Screen = "welcome" | "vehicle" | "home";
const vehicles: { id: VehicleTypeId; label: string; detail: string; icon: typeof Bus }[] = [
  { id: "shared_auto", label: "Shared Auto", detail: "3-Wheeler", icon: Compass },
  { id: "e_rickshaw", label: "E-Rickshaw", detail: "Electric", icon: Radio },
  { id: "minibus", label: "Minibus", detail: "12–24 Seats", icon: Bus },
  { id: "shuttle", label: "Shuttle", detail: "Fixed Loop", icon: TrainFront },
];
function savedVehicle(): VehicleTypeId | null {
  const value = localStorage.getItem(VEHICLE_KEY);
  return value && isVehicleTypeId(value) ? value : null;
}
function initialScreen(): Screen {
  if (location.pathname !== "/driver") history.replaceState(null, "", "/driver");
  return localStorage.getItem(CONSENT_KEY) === "accepted" ? (savedVehicle() ? "home" : "vehicle") : "welcome";
}

export default function DriverInterface() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [consent, setConsent] = useState(localStorage.getItem(CONSENT_KEY) === "accepted");
  const [vehicle, setVehicle] = useState<VehicleTypeId | null>(savedVehicle());
  const [selected, setSelected] = useState<VehicleTypeId | null>(savedVehicle());
  const [occupancy, setOccupancy] = useState<Occupancy>(null);
  const [message, setMessage] = useState("");
  const [starting, setStarting] = useState(false);
  function navigate(next: Screen) {
    history.pushState({ screen: next }, "", "/driver");
    setScreen(next);
    setMessage("");
  }
  useEffect(() => {
    const onPop = (event: PopStateEvent) => setScreen(event.state?.screen ?? initialScreen());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  function acceptConsent() {
    if (!consent) return;
    localStorage.setItem(CONSENT_KEY, "accepted");
    navigate("vehicle");
  }
  function saveVehicle() {
    if (!selected) return;
    localStorage.setItem(VEHICLE_KEY, selected);
    setVehicle(selected);
    navigate("home");
  }
  function chooseOccupancy(value: Occupancy) {
    setOccupancy(value);
  }
  async function startTrip() {
    if (!vehicle || !consent || starting) return;
    setStarting(true);
    setMessage("");
    const apiBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
    if (!apiBase) {
      setMessage("Trip start is unavailable: the frontend API base URL (VITE_API_BASE_URL) is not configured.");
      setStarting(false);
      return;
    }
    if (!navigator.geolocation) {
      setMessage("This browser does not provide location access, so a trip cannot be started.");
      setStarting(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(async () => {
      try {
        const response = await fetch(`${apiBase.replace(/\/$/, "")}/api/v1/trips/start`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ vehicle_type: vehicle, consent: true }),
        });
        if (!response.ok) throw new Error(`Trip service returned ${response.status}.`);
        const trip = await response.json() as { trip_id?: string };
        setMessage(`Trip ${trip.trip_id ?? ""} has started. Trip monitoring controls are not part of this release.`);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not connect to the trip service.");
      } finally { setStarting(false); }
    }, (error) => {
      setMessage(error.code === error.PERMISSION_DENIED ? "Location permission was not granted. Allow location access to start a trip." : "Unable to determine your location. Try again when location services are available.");
      setStarting(false);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  const currentVehicle = vehicle ? vehicleTypeConfig.find((item) => item.id === vehicle) : null;
  return <div className="driver-shell">
    <header className="driver-topbar"><div className="driver-brand"><span className="driver-brand-icon"><Radio size={20}/></span><span>InTraSense</span></div>
      {screen === "welcome" ? <span className="driver-location"><MapPin size={14}/> PUNE, IN</span> : <span className="driver-step">{screen === "vehicle" ? "STEP 1 / 2" : "DRIVER"}</span>}
    </header>
    <main className="driver-main" key={screen}>
      {screen === "welcome" && <>
        <section className="driver-welcome-hero"><div className="driver-kicker">DRIVER &amp; CONTRIBUTOR</div><h1>Welcome to<br/>InTraSense</h1><p>Help us understand how shared transport moves through Pune.</p>
          <div className="driver-tags">{vehicles.map((item) => <span key={item.id}>{item.label}</span>)}</div></section>
        <section className="driver-info-list" aria-label="How InTraSense works">
          <article><span className="driver-info-icon"><MapPin size={20}/></span><div><h2>GPS only during active trips</h2><p>Location is collected only after you choose to start a trip, to help understand public and shared transport mobility.</p></div></article>
          <article><span className="driver-info-icon"><ShieldCheck size={20}/></span><div><h2>Your choice matters</h2><p>Participation is voluntary. You can use the app without contributing trip location data.</p></div></article>
          <article><span className="driver-info-icon"><Route size={20}/></span><div><h2>Better visibility for Pune</h2><p>Your trip data can help build a clearer picture of routes and shared mobility needs.</p></div></article>
        </section>
        <section className="driver-consent"><div className="driver-consent-heading"><span>PRIVACY &amp; CONSENT</span><span>LOCATION DURING TRIPS</span></div><label className="driver-check-label"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)}/><span>I agree to share my location during trips I choose to start.</span></label><p>Location access is requested only when you press Start Trip. You may withdraw consent by clearing your saved app data.</p></section>
        <button className="driver-primary" disabled={!consent} onClick={acceptConsent}>Continue <ChevronRight size={18}/></button><p className="driver-hint">{consent ? "You can choose whether to start each trip." : "Please accept the consent above to continue."}</p>
      </>}
      {screen === "vehicle" && <>
        <div className="driver-section-eyebrow">PUNE TRANSIT NETWORK</div><h1 className="driver-title">Select Your Vehicle</h1><p className="driver-subtitle">Choose the vehicle you operate in Pune. You can change this later.</p>
        <div className="driver-vehicle-grid" role="radiogroup" aria-label="Vehicle type">{vehicles.map(({id,label,detail,icon:Icon}) => <button key={id} type="button" role="radio" aria-checked={selected === id} onClick={() => setSelected(id)} className={`driver-vehicle-card ${selected === id ? "is-selected" : ""}`}><span className="driver-card-top"><span className="driver-vehicle-icon"><Icon size={24}/></span><CheckCircle2 size={22} className="driver-check"/></span><span className="driver-vehicle-label">{label}</span><span className="driver-vehicle-detail">{detail}</span></button>)}</div>
        <div className="driver-selection-note"><LockKeyhole size={17}/><span>Your selection is saved on this device and used to identify your vehicle type.</span></div>
        <button className="driver-primary driver-vehicle-continue" disabled={!selected} onClick={saveVehicle}>Continue <ChevronRight size={18}/></button>
      </>}
      {screen === "home" && <>
        <section className="driver-home-intro"><div><h1>Hello, Driver</h1><span className="driver-ready"><i/> Ready to contribute</span></div></section>
        <section className="driver-selected-vehicle"><div className="driver-vehicle-icon"><Bus size={23}/></div><div className="driver-selected-copy"><span>SELECTED VEHICLE</span><strong>{currentVehicle?.label ?? "Vehicle"}</strong></div><button className="driver-change" onClick={() => {setSelected(vehicle);navigate("vehicle");}}>Change <ArrowLeft size={14}/></button></section>
        <section className="driver-start-wrap"><button className="driver-start" onClick={startTrip} disabled={starting}><Play size={24} fill="currentColor"/><span>{starting ? "Starting…" : "Start Trip"}</span></button><p>Location access is requested only after you choose to start a trip.</p>{message && <div className="driver-message" role="status">{message}</div>}</section>
        <section className="driver-occupancy"><div className="driver-occupancy-label"><span>PASSENGER OCCUPANCY (OPTIONAL)</span><strong>{occupancy ? occupancy[0].toUpperCase()+occupancy.slice(1) : "Not set"}</strong></div><div className="driver-occupancy-options" role="group" aria-label="Passenger occupancy">{([{label:"Not set",value:null},{label:"Empty",value:"empty"},{label:"Half",value:"half"},{label:"Full",value:"full"}] as const).map(({label,value}) => <button key={label} aria-pressed={occupancy === value} className={occupancy === value ? "selected" : ""} onClick={() => chooseOccupancy(value)}>{label}</button>)}</div><p className="driver-help"><CircleHelp size={14}/> Optional trip detail. You can leave this unset.</p></section>
        <footer className="driver-privacy-note"><LockKeyhole size={14}/> Location is collected during active trips only</footer>
      </>}
    </main>
  </div>;
}
