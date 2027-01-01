import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Bus, CheckCircle2, ChevronRight, CircleHelp, Compass, Cloud, CloudOff, CloudUpload, Clock3, LockKeyhole, MapPin, Navigation, Play, Radio, Route, ShieldCheck, Signal, TrainFront, Wifi, XCircle } from "lucide-react";
import { isVehicleTypeId, vehicleTypeConfig, type VehicleTypeId } from "../data/vehicleTypes";
import DriverActiveMap from "./DriverActiveMap";
import { clearStartIntent, clearTripSessions, getQueuedPings, getStartIntent, getTripSession, openDriverDatabase, queuePing, removeConfirmedPings, saveStartIntent, saveTripSession, type DriverPing, type PassengerLoad, type StartIntent, type TripSession } from "./driverTripStore";
import "./DriverInterface.css";

const CONSENT_KEY = "intrasense.driver.consent.v1";
const VEHICLE_KEY = "intrasense.driver.vehicle.v1";
type Screen = "welcome" | "vehicle" | "home" | "active" | "sync" | "summary" | "recovery" | "start-recovery";
type SyncState = "idle" | "offline" | "syncing" | "synced" | "failed";
type GpsState = "waiting" | "ready" | "weak" | "error";
type WakeLockSentinel = {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: "release", listener: () => void): void;
};
type WakeLockNavigator = Navigator & {
  wakeLock?: { request(type: "screen"): Promise<WakeLockSentinel> };
};
type Fix = { lat: number; lon: number; speed: number; heading: number | null; accuracy: number | null; at: number };
const PING_INTERVAL_MS = 5000;
const SYNC_BATCH_SIZE = 100;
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
function apiRoot(): string | null {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return configured?.trim().replace(/\/$/, "") || null;
}
async function responseJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) as Record<string, unknown> : {}; } catch { /* handled as an invalid response below */ }
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : `Request failed (${response.status}).`;
    throw new HttpApiError(detail, response.status);
  }
  return data;
}
class HttpApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
function distanceBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const earth = 6371000;
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
function formatDuration(start: string, end: string | number): string {
  const seconds = Math.max(0, Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${minutes}m ${String(remaining).padStart(2, "0")}s`;
}
function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}
function pingPayload(ping: DriverPing): Omit<DriverPing, "trip_id"> {
  const { trip_id, ...payload } = ping;
  void trip_id;
  return payload;
}
function mapPosition(position: GeolocationPosition): Fix {
  const { latitude, longitude, speed, heading, accuracy } = position.coords;
  return { lat: latitude, lon: longitude, speed: Math.max(0, (speed ?? 0) * 3.6), heading: heading === null ? null : (heading + 360) % 360, accuracy: Number.isFinite(accuracy) ? accuracy : null, at: position.timestamp || Date.now() };
}

export default function DriverInterface() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [consent, setConsent] = useState(localStorage.getItem(CONSENT_KEY) === "accepted");
  const [vehicle, setVehicle] = useState<VehicleTypeId | null>(savedVehicle());
  const [selected, setSelected] = useState<VehicleTypeId | null>(savedVehicle());
  const [occupancy, setOccupancy] = useState<PassengerLoad>(null);
  const [session, setSession] = useState<TripSession | null>(null);
  const [startIntent, setStartIntent] = useState<StartIntent | null>(null);
  const [booting, setBooting] = useState(true);
  const [starting, setStarting] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [gpsState, setGpsState] = useState<GpsState>("waiting");
  const [online, setOnline] = useState(navigator.onLine);
  const [syncState, setSyncState] = useState<SyncState>("idle");
  const [pendingCount, setPendingCount] = useState(0);
  const [syncProgress, setSyncProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const [lastFix, setLastFix] = useState<Fix | null>(null);
  const [wakeLockState, setWakeLockState] = useState<"active" | "released" | "unavailable">("released");
  const watcherRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const latestFixRef = useRef<Fix | null>(null);
  const previousPointRef = useRef<{ lat: number; lon: number; at: number } | null>(null);
  const occupancyRef = useRef<PassengerLoad>(null);
  const pingWritesRef = useRef<Promise<void>>(Promise.resolve());
  const sessionRef = useRef<TripSession | null>(null);
  const syncLockRef = useRef(false);
  const finishRequestedRef = useRef(false);
  const finishingRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const api = apiRoot();

  const patchSession = useCallback((change: Partial<TripSession>) => {
    setSession((current) => {
      if (!current) return current;
      const next = { ...current, ...change };
      sessionRef.current = next;
      void saveTripSession(next).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not save trip recovery data."));
      return next;
    });
  }, []);

  useEffect(() => {
    let alive = true;
    void Promise.all([getTripSession(), getStartIntent()]).then(async ([saved, pendingStart]) => {
      if (!alive) return;
      if (saved) {
        sessionRef.current = saved;
        setSession(saved);
        setPendingCount((await getQueuedPings(saved.tripId)).length);
        setScreen(saved.status === "completed" ? "summary" : "recovery");
      } else if (pendingStart) {
        setStartIntent(pendingStart);
        setScreen("start-recovery");
      }
    }).catch((reason: unknown) => {
      if (alive) setError(reason instanceof Error ? reason.message : "Could not read saved trip data.");
    }).finally(() => { if (alive) setBooting(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, []);
  useEffect(() => {
    if (screen !== "active") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [screen]);
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (sessionRef.current?.status === "active") { setScreen("active"); return; }
      setScreen(event.state?.screen ?? initialScreen());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((next: Screen) => {
    history.pushState({ screen: next }, "", "/driver");
    setScreen(next);
    setMessage("");
  }, []);

  const syncPending = useCallback(async (active: TripSession): Promise<boolean> => {
    if (syncLockRef.current) return false;
    if (!api) { setSyncState("failed"); setError("Sync is unavailable: VITE_API_BASE_URL is not configured."); return false; }
    if (!navigator.onLine) { setSyncState("offline"); return false; }
    syncLockRef.current = true;
    setSyncState("syncing");
    setError("");
    try {
      let queue = await getQueuedPings(active.tripId);
      const total = queue.length;
      let sent = 0;
      setPendingCount(total);
      setSyncProgress(0);
      while (queue.length) {
        const batch = queue.slice(0, SYNC_BATCH_SIZE);
        const response = await fetch(`${api}/api/v1/ingest/pings`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${active.accessToken}` },
          body: JSON.stringify({ trip_id: active.tripId, pings: batch.map(pingPayload) }),
        });
        const result = await responseJson(response);
        const accepted = result.accepted;
        const duplicates = result.duplicates;
        if (typeof accepted !== "number" || typeof duplicates !== "number" || accepted < 0 || duplicates < 0 || accepted + duplicates !== batch.length) {
          throw new Error("The server returned an invalid ping receipt. Queued pings were kept.");
        }
        await removeConfirmedPings(batch.map((ping) => ping.ping_id));
        sent += batch.length;
        setPendingCount(total - sent);
        setSyncProgress(total ? Math.round(sent / total * 100) : 100);
        queue = await getQueuedPings(active.tripId);
      }
      if (sent) patchSession({ syncedPingCount: active.syncedPingCount + sent, lastSuccessfulSync: new Date().toISOString() });
      setSyncState("synced");
      setPendingCount(0);
      return true;
    } catch (reason) {
      setSyncState("failed");
      setError(reason instanceof Error ? reason.message : "Ping sync failed. Pending pings remain saved on this device.");
      setPendingCount((await getQueuedPings(active.tripId).catch(() => [] as DriverPing[])).length);
      return false;
    } finally { syncLockRef.current = false; }
  }, [api, patchSession]);

  const requestWakeLock = useCallback(async () => {
    const wakeLock = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLock) {
      setWakeLockState("unavailable");
      setError("Screen wake lock is unavailable. Keep the phone screen on manually during the trip.");
      return;
    }
    try {
      const sentinel = await wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeLockState("active");
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
          setWakeLockState("released");
        }
      });
    } catch {
      setWakeLockState("unavailable");
      setError("Screen wake lock could not be requested. Keep the phone screen on manually during the trip.");
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (!sentinel) {
      setWakeLockState("released");
      return;
    }
    try {
      await sentinel.release();
      setWakeLockState("released");
    } catch {
      setWakeLockState("unavailable");
      setError("Screen wake lock could not be released.");
    }
  }, []);

  const stopTracking = useCallback(() => {
    if (watcherRef.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watcherRef.current);
    if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
    watcherRef.current = null;
    pingTimerRef.current = null;
    setTracking(false);
    void releaseWakeLock();
  }, [releaseWakeLock]);

  const endOnServer = useCallback(async (active: TripSession) => {
    if (finishingRef.current) return;
    if (!api) { setError("Trip ending is unavailable: VITE_API_BASE_URL is not configured."); return; }
    finishingRef.current = true;
    setMessage("Saving trip end…");
    try {
      const response = await fetch(`${api}/api/v1/trips/end`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${active.accessToken}` },
        body: JSON.stringify({ trip_id: active.tripId, ended_at: new Date().toISOString() }),
      });
      const result = await responseJson(response);
      if (result.trip_id !== active.tripId || result.status !== "completed" || typeof result.ended_at !== "string" || Number.isNaN(Date.parse(result.ended_at))) throw new Error("The trip service returned an invalid end confirmation.");
      const finished = { ...active, accessToken: "", status: "completed" as const, endedAt: result.ended_at };
      await saveTripSession(finished);
      sessionRef.current = finished;
      setSession(finished);
      setMessage("");
      finishRequestedRef.current = false;
      go("summary");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not confirm trip end. The saved trip is still available to retry.");
    } finally { finishingRef.current = false; }
  }, [api, go]);

  const finishTrip = useCallback(async (active: TripSession) => {
    if (finishingRef.current) return;
    const synced = await syncPending(active);
    if (!synced) {
      setMessage("Trip tracking is paused. Pending pings must be confirmed by the server before this trip can be ended.");
      return;
    }
    if ((await getQueuedPings(active.tripId)).length > 0) {
      setMessage("Some pings are still waiting for server confirmation. Retry sync before ending the trip.");
      return;
    }
    await endOnServer(sessionRef.current ?? active);
  }, [endOnServer, syncPending]);

  useEffect(() => {
    if (tracking && session?.status === "active") {
      if (!navigator.geolocation) return;
      watcherRef.current = navigator.geolocation.watchPosition((position) => {
        const fix = mapPosition(position);
        if (fix.accuracy !== null && fix.accuracy > 100) {
          latestFixRef.current = null;
          setGpsState("weak");
          return;
        }
        latestFixRef.current = fix;
        setGpsState("ready");
        const current = sessionRef.current;
        if (current?.startedAt && fix.at < Date.parse(current.startedAt)) { latestFixRef.current = null; return; }
        setLastFix(fix);
        const previous = previousPointRef.current;
        const point = { lat: fix.lat, lon: fix.lon, at: fix.at };
        if (previous) {
          const meters = distanceBetween(previous, point);
          const elapsedSeconds = Math.max(0.1, (point.at - previous.at) / 1000);
          if (meters >= 5 && meters <= elapsedSeconds * 45 + 10) {
            if (current?.status === "active") patchSession({ distanceMeters: current.distanceMeters + meters, lastLocation: point, pathCoordinates: [...(current.pathCoordinates ?? []), [fix.lon, fix.lat]] });
          } else {
            if (current?.status === "active") patchSession({ lastLocation: point });
          }
        } else {
          if (current?.status === "active") patchSession({ lastLocation: point, pathCoordinates: current.pathCoordinates?.length ? current.pathCoordinates : [[fix.lon, fix.lat]] });
        }
        previousPointRef.current = point;
      }, (reason) => {
        setGpsState("error");
        setError(reason.code === reason.PERMISSION_DENIED ? "Location permission was denied. Tracking is paused; allow location access to continue this trip." : reason.code === reason.TIMEOUT ? "GPS fix timed out. Waiting for a location fix." : "Location is unavailable. Check device location services.");
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
      pingTimerRef.current = window.setInterval(() => {
        const fix = latestFixRef.current;
        const current = sessionRef.current;
        if (!fix || !current || current.status !== "active") return;
        if (fix.accuracy !== null && fix.accuracy > 100) { setGpsState("weak"); return; }
        if (fix.speed > 100) { setError("This location fix reports speed above the backend's 100 km/h limit. Waiting for a valid fix."); return; }
        const ping: DriverPing = {
          ping_id: crypto.randomUUID(), trip_id: current.tripId, timestamp: new Date(fix.at).toISOString(),
          lat: fix.lat, lon: fix.lon, speed_kmh: fix.speed, heading: fix.heading,
          accuracy_m: fix.accuracy, passenger_load: occupancyRef.current,
        };
        pingWritesRef.current = pingWritesRef.current.then(async () => {
          await queuePing(ping);
          setPendingCount((await getQueuedPings(current.tripId)).length);
          if (navigator.onLine) await syncPending(current);
          else setSyncState("offline");
        }).catch((reason: unknown) => { setError(reason instanceof Error ? reason.message : "Could not save this location ping locally."); });
      }, PING_INTERVAL_MS);
    }
    return () => {
      if (watcherRef.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watcherRef.current);
      if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
      watcherRef.current = null;
      pingTimerRef.current = null;
    };
  }, [tracking, session?.tripId, session?.status, patchSession, syncPending]);

  useEffect(() => {
    if (!online || pendingCount === 0 || !session || session.status !== "active") return;
    const timer = window.setTimeout(() => void syncPending(session), 0);
    return () => window.clearTimeout(timer);
  }, [online, pendingCount, session, syncPending]);
  useEffect(() => {
    if (!finishRequestedRef.current || !online || !session || session.status !== "active") return;
    const timer = window.setTimeout(() => void finishTrip(session), 0);
    return () => window.clearTimeout(timer);
  }, [online, pendingCount, session, finishTrip]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && tracking && session?.status === "active") void requestWakeLock();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [tracking, session?.status, requestWakeLock]);

  useEffect(() => () => { void releaseWakeLock(); }, [releaseWakeLock]);

  async function startTrip() {
    if (!vehicle || !consent || starting) return;
    setStarting(true); setError(""); setMessage("");
    if (!api) { setError("Trip start is unavailable: the frontend API base URL (VITE_API_BASE_URL) is not configured."); setStarting(false); return; }
    try { await openDriverDatabase(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Durable trip storage is unavailable."); setStarting(false); return; }
    if (!navigator.geolocation) { setError("This browser does not support location access, so a trip cannot be started."); setStarting(false); return; }
    navigator.geolocation.getCurrentPosition(async () => {
      try {
        const intent: StartIntent = { id: "pending-start", createdAt: new Date().toISOString(), vehicleType: vehicle };
        await saveStartIntent(intent);
        setStartIntent(intent);
        const response = await fetch(`${api}/api/v1/trips/start`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ vehicle_type: vehicle, consent: true }),
        });
        const result = await responseJson(response);
        if (typeof result.trip_id !== "string" || typeof result.access_token !== "string" || result.status !== "active" || typeof result.started_at !== "string" || Number.isNaN(Date.parse(result.started_at))) throw new Error("Trip service returned an invalid start confirmation. No tracking was started.");
        const created: TripSession = { tripId: result.trip_id, accessToken: result.access_token, vehicleType: vehicle, startedAt: result.started_at, endedAt: null, status: "active", distanceMeters: 0, lastLocation: null, pathCoordinates: [], syncedPingCount: 0, lastSuccessfulSync: null };
        await saveTripSession(created);
        sessionRef.current = created; previousPointRef.current = null; latestFixRef.current = null;
        setSession(created);
        await clearStartIntent();
        setStartIntent(null); setPendingCount(0); setSyncState("idle"); setGpsState("waiting"); setTracking(true); setNow(Date.now()); go("active"); void requestWakeLock();
      } catch (reason) {
        if (reason instanceof HttpApiError && reason.status >= 400 && reason.status < 500) {
          await clearStartIntent().catch(() => undefined);
          setStartIntent(null);
        }
        setError(reason instanceof Error ? reason.message : "Could not start trip. Try again when the trip service is available.");
      } finally { setStarting(false); }
    }, (reason) => {
      setError(reason.code === reason.PERMISSION_DENIED ? "Location permission was denied. Allow location access to start a trip." : reason.code === reason.TIMEOUT ? "Could not get a GPS fix before timeout. Check location services and try again." : "Your location is unavailable. Check device location services and try again.");
      setStarting(false);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  async function endTrip() {
    if (!session || session.status !== "active") return;
    if (!window.confirm("End this trip now? Tracking will stop, and queued pings must sync before the backend can confirm the trip end.")) return;
    stopTracking(); finishRequestedRef.current = true; setError("");
    await pingWritesRef.current;
    if (!navigator.onLine) {
      setSyncState("offline");
      setMessage("Tracking is stopped. This backend can only accept pings while a trip is active, so queued pings must upload before the trip can be ended. Reconnect to finish.");
      return;
    }
    await finishTrip(session);
  }

  async function finishRecoveredTrip() {
    if (!session) return;
    setError("");
    if (!navigator.onLine) { setError("Reconnect before resolving this saved trip. The backend has no trip-status lookup, so a new trip cannot safely be started yet."); return; }
    finishRequestedRef.current = true;
    await finishTrip(session);
  }

  async function refreshPending() {
    if (!session) return;
    try { setPendingCount((await getQueuedPings(session.tripId)).length); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not read queued pings."); }
  }

  const currentVehicle = vehicle ? vehicleTypeConfig.find((item) => item.id === vehicle) : null;
  const sessionVehicle = session ? vehicleTypeConfig.find((item) => item.id === session.vehicleType) : null;
  const activeDuration = session ? formatDuration(session.startedAt, now) : "—";
  const canStart = !booting && !session && !startIntent;
  const trySync = async () => { if (session) { await syncPending(session); await refreshPending(); } };

  if (booting) return <div className="driver-shell"><div className="driver-loading" role="status">Checking saved trip…</div></div>;
  return <div className="driver-shell">
    <header className="driver-topbar"><div className="driver-brand"><span className="driver-brand-icon"><Radio size={20}/></span><span>InTraSense</span></div>
      {screen === "welcome" ? <span className="driver-location"><MapPin size={14}/> PUNE, IN</span> : <span className="driver-step">{screen === "vehicle" ? "STEP 1 / 2" : screen === "active" ? "TRIP ACTIVE" : screen === "sync" ? "SYNC STATUS" : screen === "summary" ? "TRIP SUMMARY" : screen === "recovery" ? "TRIP RECOVERY" : "DRIVER"}</span>}
    </header>
    <main className="driver-main">
      {screen === "welcome" && <>
        <section className="driver-welcome-hero"><div className="driver-kicker">DRIVER &amp; CONTRIBUTOR</div><h1>Welcome to<br/>InTraSense</h1><p>Help us understand how shared transport moves through Pune.</p><div className="driver-tags">{vehicles.map((item) => <span key={item.id}>{item.label}</span>)}</div></section>
        <section className="driver-info-list" aria-label="How InTraSense works"><article><span className="driver-info-icon"><MapPin size={20}/></span><div><h2>GPS only during active trips</h2><p>Location is collected only after you choose to start a trip, to help understand public and shared transport mobility.</p></div></article><article><span className="driver-info-icon"><ShieldCheck size={20}/></span><div><h2>Your choice matters</h2><p>Participation is voluntary. You can use the app without contributing trip location data.</p></div></article><article><span className="driver-info-icon"><Route size={20}/></span><div><h2>Better visibility for Pune</h2><p>Your trip data can help build a clearer picture of routes and shared mobility needs.</p></div></article></section>
        <section className="driver-consent"><div className="driver-consent-heading"><span>PRIVACY &amp; CONSENT</span><span>LOCATION DURING TRIPS</span></div><label className="driver-check-label"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)}/><span>I agree to share my location during trips I choose to start.</span></label><p>Location access is requested only when you press Start Trip. You may withdraw consent by clearing your saved app data.</p></section>
        <button className="driver-primary" disabled={!consent} onClick={() => { localStorage.setItem(CONSENT_KEY, "accepted"); go("vehicle"); }}>Continue <ChevronRight size={18}/></button><p className="driver-hint">{consent ? "You can choose whether to start each trip." : "Please accept the consent above to continue."}</p>
      </>}
      {screen === "vehicle" && <>
        <div className="driver-section-eyebrow">PUNE TRANSIT NETWORK</div><h1 className="driver-title">Select Your Vehicle</h1><p className="driver-subtitle">Choose the vehicle you operate in Pune. You can change this later.</p>
        <div className="driver-vehicle-grid" role="radiogroup" aria-label="Vehicle type">{vehicles.map(({id,label,detail,icon:Icon}) => <button key={id} type="button" role="radio" aria-checked={selected === id} onClick={() => setSelected(id)} className={`driver-vehicle-card ${selected === id ? "is-selected" : ""}`}><span className="driver-card-top"><span className="driver-vehicle-icon"><Icon size={24}/></span><CheckCircle2 size={22} className="driver-check"/></span><span className="driver-vehicle-label">{label}</span><span className="driver-vehicle-detail">{detail}</span></button>)}</div>
        <div className="driver-selection-note"><LockKeyhole size={17}/><span>Your selection is saved on this device and used to identify your vehicle type.</span></div><button className="driver-primary driver-vehicle-continue" disabled={!selected} onClick={() => { if (!selected) return; localStorage.setItem(VEHICLE_KEY, selected); setVehicle(selected); go("home"); }}>Continue <ChevronRight size={18}/></button>
      </>}
      {screen === "start-recovery" && startIntent && <>
        <div className="driver-recovery-icon"><XCircle size={25}/></div><div className="driver-section-eyebrow">START RESULT UNKNOWN</div><h1 className="driver-title">Trip start needs review</h1><p className="driver-subtitle">A start request for {vehicleTypeConfig.find((item) => item.id === startIntent.vehicleType)?.label ?? startIntent.vehicleType} was sent at {new Date(startIntent.createdAt).toLocaleString()}, but this device did not save a confirmed response.</p><p className="driver-recovery-warning">The backend has no idempotency key or trip-status lookup. A retry could create a duplicate trip, so another Start Trip request is blocked. Contact the service operator to resolve the unknown request before clearing this app's saved data.</p>
      </>}
      {screen === "home" && <>
        {session && <div className="driver-recovery-alert" role="alert"><CloudOff size={20}/><div><strong>A saved trip needs attention</strong><span>This trip must be resolved before another trip can start.</span></div><button onClick={() => go("recovery")}>Review</button></div>}
        <section className="driver-home-intro"><div><h1>Hello, Driver</h1><span className="driver-ready"><i/> Ready to contribute</span></div></section>
        <section className="driver-selected-vehicle"><div className="driver-vehicle-icon"><Bus size={23}/></div><div className="driver-selected-copy"><span>SELECTED VEHICLE</span><strong>{currentVehicle?.label ?? "Vehicle"}</strong></div><button className="driver-change" disabled={!canStart} onClick={() => {setSelected(vehicle);go("vehicle");}}>Change <ArrowLeft size={14}/></button></section>
        <section className="driver-start-wrap"><button className="driver-start" onClick={startTrip} disabled={!canStart || starting}><Play size={24} fill="currentColor"/><span>{starting ? "Starting…" : "Start Trip"}</span></button><p>Location permission is requested only after you choose to start a trip.</p>{error && !session && <div className="driver-message" role="alert">{error}</div>}</section>
        <section className="driver-occupancy"><div className="driver-occupancy-label"><span>PASSENGER OCCUPANCY (OPTIONAL)</span><strong>{occupancy ? occupancy[0].toUpperCase()+occupancy.slice(1) : "Not set"}</strong></div><div className="driver-occupancy-options" role="group" aria-label="Passenger occupancy">{([{label:"Not set",value:null},{label:"Empty",value:"empty"},{label:"Half",value:"half"},{label:"Full",value:"full"}] as const).map(({label,value}) => <button key={label} aria-pressed={occupancy === value} className={occupancy === value ? "selected" : ""} onClick={() => { occupancyRef.current = value; setOccupancy(value); }}>{label}</button>)}</div><p className="driver-help"><CircleHelp size={14}/> Optional trip detail. You can leave this unset.</p></section>
        <footer className="driver-privacy-note"><LockKeyhole size={14}/> Location is collected during active trips only</footer>
      </>}
      {screen === "active" || screen === "sync" ? session?.status === "active" && <div hidden={screen !== "active"} aria-hidden={screen !== "active"}>
        <div className="driver-live-status"><span className={online ? "status-online" : "status-offline"}>{online ? <Wifi size={15}/> : <Wifi size={15}/>} {online ? "Network available" : "Offline"}</span><span className={`gps-${gpsState}`}>{gpsState === "ready" ? <Navigation size={15}/> : gpsState === "error" ? <XCircle size={15}/> : <MapPin size={15}/>} GPS {gpsState === "ready" ? "tracking" : gpsState === "weak" ? "low accuracy" : gpsState === "error" ? "unavailable" : "acquiring"}</span><span>{wakeLockState === "active" ? "Screen awake" : wakeLockState === "unavailable" ? "Screen wake unavailable" : "Screen wake released"}</span></div>
        <section className="driver-active-heading"><div className="driver-ready"><i/> ACTIVE TRIP</div><h1>On the move</h1><p>{sessionVehicle?.label ?? session.vehicleType} · Started {new Date(session.startedAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</p></section>
        <section className="driver-trip-stats"><article><Clock3 size={18}/><span>DURATION</span><strong>{activeDuration}</strong></article><article><Route size={18}/><span>DISTANCE</span><strong>{formatDistance(session.distanceMeters)}</strong></article></section>
        <DriverActiveMap position={lastFix} path={session.pathCoordinates ?? []} gpsState={gpsState}/>
        <section className="driver-occupancy"><div className="driver-occupancy-label"><span>PASSENGER OCCUPANCY (OPTIONAL)</span><strong>{occupancy ? occupancy[0].toUpperCase()+occupancy.slice(1) : "Not set"}</strong></div><div className="driver-occupancy-options" role="group" aria-label="Passenger occupancy">{([{label:"Not set",value:null},{label:"Empty",value:"empty"},{label:"Half",value:"half"},{label:"Full",value:"full"}] as const).map(({label,value}) => <button key={label} aria-pressed={occupancy === value} className={occupancy === value ? "selected" : ""} onClick={() => { occupancyRef.current = value; setOccupancy(value); }}>{label}</button>)}</div></section>
        {gpsState === "error" && <button className="driver-sync-link" onClick={() => { stopTracking(); setGpsState("waiting"); setError(""); window.setTimeout(() => { setTracking(true); void requestWakeLock(); }, 100); }}><Navigation size={16}/> Retry location access</button>}
        <button className="driver-sync-link" onClick={() => {void refreshPending();go("sync");}}><Cloud size={16}/> Sync status <span>{pendingCount} pending</span><ChevronRight size={16}/></button>
        {error && <div className="driver-message" role="alert">{error}</div>}{message && <div className="driver-message" role="status">{message}</div>}
        <button className="driver-end-trip" onClick={() => void endTrip()}>End Trip</button>
      </div> : null}
      {screen === "sync" && session && <>
        <button className="driver-back" onClick={() => go(session.status === "completed" ? "summary" : "active")}><ArrowLeft size={17}/> Back to trip</button><div className="driver-section-eyebrow">TRIP DATA</div><h1 className="driver-title">Offline &amp; Sync States</h1><p className="driver-subtitle">Location pings are saved to this device before upload. Only server-confirmed pings are removed from the queue.</p>
        <section className={`driver-sync-panel sync-${syncState}`} aria-live="polite"><div className="driver-sync-icon">{syncState === "syncing" ? <CloudUpload size={24}/> : !online ? <CloudOff size={24}/> : syncState === "failed" ? <XCircle size={24}/> : <Cloud size={24}/>}</div><div className="driver-sync-content"><strong>{!online ? "Offline · queued locally" : syncState === "syncing" ? "Syncing trip data" : syncState === "failed" ? "Sync failed · retry required" : syncState === "synced" ? "Sync completed" : pendingCount ? "Pings waiting to sync" : "Online · queue clear"}</strong><span>{pendingCount} {pendingCount === 1 ? "ping" : "pings"} pending on this device</span></div></section>
        {syncState === "syncing" && <div className="driver-progress"><div><span>Upload progress</span><strong>{syncProgress}%</strong></div><progress value={syncProgress} max="100"/></div>}
        <section className="driver-sync-details"><div><span>Network</span><strong>{online ? "Browser reports online" : "Offline"}</strong></div><div><span>GPS</span><strong>{gpsState === "ready" ? "Receiving fixes" : gpsState === "error" ? "Unavailable" : "Not currently receiving"}</strong></div><div><span>Last server receipt</span><strong>{session.lastSuccessfulSync ? new Date(session.lastSuccessfulSync).toLocaleString() : "No successful upload yet"}</strong></div><div><span>Confirmed pings this trip</span><strong>{session.syncedPingCount}</strong></div></section>
        {error && <div className="driver-message" role="alert">{error}</div>}{!online && <p className="driver-sync-note">Queued pings remain in IndexedDB. Sync will retry when the browser reports a connection.</p>}
        <button className="driver-primary" onClick={() => void trySync()} disabled={!online || syncState === "syncing" || pendingCount === 0}>{syncState === "syncing" ? "Syncing…" : "Sync Now"} <CloudUpload size={17}/></button>
      </>}
      {screen === "recovery" && session && <>
        <div className="driver-recovery-icon"><CloudOff size={25}/></div><div className="driver-section-eyebrow">SAVED TRIP</div><h1 className="driver-title">Trip needs review</h1><p className="driver-subtitle">This device has a saved trip from {new Date(session.startedAt).toLocaleString()}. Tracking has not resumed. The backend has no status lookup, so this trip cannot be assumed active or completed.</p>
        <section className="driver-sync-details"><div><span>Vehicle</span><strong>{sessionVehicle?.label ?? session.vehicleType}</strong></div><div><span>Recorded distance</span><strong>{formatDistance(session.distanceMeters)}</strong></div><div><span>Queued pings</span><strong>{pendingCount}</strong></div><div><span>Last successful sync</span><strong>{session.lastSuccessfulSync ? new Date(session.lastSuccessfulSync).toLocaleString() : "No successful upload"}</strong></div></section>
        <p className="driver-recovery-warning">A new trip is blocked to avoid creating a duplicate. Resolve this saved trip while online. The server must confirm uploads before the end request because its ping endpoint rejects completed trips.</p>
        {error && <div className="driver-message" role="alert">{error}</div>}{message && <div className="driver-message" role="status">{message}</div>}
        <button className="driver-primary" onClick={() => void finishRecoveredTrip()} disabled={!online}>Sync pings and end saved trip <ChevronRight size={17}/></button><button className="driver-sync-link" onClick={() => {void refreshPending();go("sync");}}><Cloud size={16}/> Review sync status <ChevronRight size={16}/></button>
      </>}
      {screen === "summary" && session && <>
        <div className="driver-summary-icon"><CheckCircle2 size={30}/></div><div className="driver-section-eyebrow">TRIP COMPLETE</div><h1 className="driver-title">Trip Completed</h1><p className="driver-subtitle">Your trip end was confirmed by the server at {session.endedAt ? new Date(session.endedAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) : "an unknown time"}.</p>
        <section className="driver-trip-stats"><article><Route size={18}/><span>DISTANCE</span><strong>{formatDistance(session.distanceMeters)}</strong><small>Recorded GPS movement</small></article><article><Clock3 size={18}/><span>DURATION</span><strong>{session.endedAt ? formatDuration(session.startedAt, session.endedAt) : "—"}</strong><small>Server confirmed trip time</small></article></section>
        <section className="driver-summary-vehicle"><div className="driver-vehicle-icon"><Bus size={22}/></div><div><span>VEHICLE TYPE</span><strong>{sessionVehicle?.label ?? session.vehicleType}</strong></div></section>
        <section className="driver-summary-sync"><div className="driver-summary-sync-title"><Signal size={18}/><strong>{pendingCount > 0 ? "Pings pending upload" : session.syncedPingCount > 0 ? "All recorded pings synced" : "No pings recorded"}</strong></div><p>{session.syncedPingCount} pings confirmed by the server · {pendingCount} pending on this device</p>{session.lastSuccessfulSync && <small>Last receipt: {new Date(session.lastSuccessfulSync).toLocaleString()}</small>}{pendingCount > 0 && <button className="driver-sync-link" onClick={() => go("sync")}>Review pending sync <ChevronRight size={16}/></button>}</section>
        <button className="driver-primary" disabled={pendingCount > 0} onClick={async () => { try { await clearTripSessions(); sessionRef.current=null;setSession(null);setPendingCount(0);setOccupancy(null);occupancyRef.current=null;go("home"); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not clear the completed trip."); } }}>{pendingCount ? "Pending pings must be resolved first" : "Start Another Trip"} <ChevronRight size={18}/></button>
        {error && <div className="driver-message" role="alert">{error}</div>}
      </>}
    </main>
  </div>;
}
