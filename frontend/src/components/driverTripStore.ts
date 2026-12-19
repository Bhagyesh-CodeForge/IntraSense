export type PassengerLoad = "empty" | "half" | "full" | null;

export type DriverPing = {
  ping_id: string;
  trip_id: string;
  timestamp: string;
  lat: number;
  lon: number;
  speed_kmh: number;
  heading: number | null;
  accuracy_m: number | null;
  passenger_load: PassengerLoad;
};

export type TripSession = {
  tripId: string;
  accessToken: string;
  vehicleType: string;
  startedAt: string;
  endedAt: string | null;
  status: "active" | "completed";
  distanceMeters: number;
  lastLocation: { lat: number; lon: number } | null;
  pathCoordinates: [number, number][];
  syncedPingCount: number;
  lastSuccessfulSync: string | null;
};

const DB_NAME = "intrasense-driver-trips";
const DB_VERSION = 2;
const SESSION_STORE = "sessions";
const PING_STORE = "pings";
const START_INTENT_STORE = "start-intents";

export type StartIntent = { id: "pending-start"; createdAt: string; vehicleType: string };

let databasePromise: Promise<IDBDatabase> | undefined;

export function openDriverDatabase(): Promise<IDBDatabase> {
  if (!("indexedDB" in window)) return Promise.reject(new Error("This browser does not support durable offline trip storage."));
  if (!databasePromise) {
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SESSION_STORE)) db.createObjectStore(SESSION_STORE, { keyPath: "tripId" });
        if (!db.objectStoreNames.contains(PING_STORE)) {
          const pings = db.createObjectStore(PING_STORE, { keyPath: "ping_id" });
          pings.createIndex("trip_id", "trip_id", { unique: false });
        }
        if (!db.objectStoreNames.contains(START_INTENT_STORE)) db.createObjectStore(START_INTENT_STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Could not open offline trip storage."));
      request.onblocked = () => reject(new Error("Offline trip storage is blocked by another open app tab."));
    }).catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise!;
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Offline storage transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Offline storage transaction was cancelled."));
  });
}

export async function saveTripSession(session: TripSession): Promise<void> {
  const db = await openDriverDatabase();
  const tx = db.transaction(SESSION_STORE, "readwrite");
  tx.objectStore(SESSION_STORE).put(session);
  await transactionDone(tx);
}

export async function clearTripSessions(): Promise<void> {
  const db = await openDriverDatabase();
  const tx = db.transaction(SESSION_STORE, "readwrite");
  tx.objectStore(SESSION_STORE).clear();
  await transactionDone(tx);
}

export async function saveStartIntent(intent: StartIntent): Promise<void> {
  const db = await openDriverDatabase();
  const tx = db.transaction(START_INTENT_STORE, "readwrite");
  tx.objectStore(START_INTENT_STORE).put(intent);
  await transactionDone(tx);
}

export async function getStartIntent(): Promise<StartIntent | null> {
  const db = await openDriverDatabase();
  const tx = db.transaction(START_INTENT_STORE, "readonly");
  const request = tx.objectStore(START_INTENT_STORE).get("pending-start");
  const result = await new Promise<StartIntent | undefined>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as StartIntent | undefined);
    request.onerror = () => reject(request.error);
  });
  await transactionDone(tx);
  return result ?? null;
}

export async function clearStartIntent(): Promise<void> {
  const db = await openDriverDatabase();
  const tx = db.transaction(START_INTENT_STORE, "readwrite");
  tx.objectStore(START_INTENT_STORE).delete("pending-start");
  await transactionDone(tx);
}

export async function getTripSession(): Promise<TripSession | null> {
  const db = await openDriverDatabase();
  const tx = db.transaction(SESSION_STORE, "readonly");
  const result = await new Promise<TripSession | undefined>((resolve, reject) => {
    const request = tx.objectStore(SESSION_STORE).getAll();
    request.onsuccess = () => resolve((request.result as TripSession[]).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]);
    request.onerror = () => reject(request.error);
  });
  await transactionDone(tx);
  return result ?? null;
}

export async function queuePing(ping: DriverPing): Promise<void> {
  const db = await openDriverDatabase();
  const tx = db.transaction(PING_STORE, "readwrite");
  tx.objectStore(PING_STORE).put(ping);
  await transactionDone(tx);
}

export async function getQueuedPings(tripId: string): Promise<DriverPing[]> {
  const db = await openDriverDatabase();
  const tx = db.transaction(PING_STORE, "readonly");
  const result = await new Promise<DriverPing[]>((resolve, reject) => {
    const request = tx.objectStore(PING_STORE).index("trip_id").getAll(IDBKeyRange.only(tripId));
    request.onsuccess = () => resolve((request.result as DriverPing[]).sort((a, b) => a.timestamp.localeCompare(b.timestamp)));
    request.onerror = () => reject(request.error);
  });
  await transactionDone(tx);
  return result;
}

export async function removeConfirmedPings(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openDriverDatabase();
  const tx = db.transaction(PING_STORE, "readwrite");
  const store = tx.objectStore(PING_STORE);
  ids.forEach((id) => store.delete(id));
  await transactionDone(tx);
}
