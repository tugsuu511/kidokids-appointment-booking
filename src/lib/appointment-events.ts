import "server-only";
import { Client } from "pg";

import { prisma } from "@/lib/prisma";

export type AppointmentChange = {
  appointmentId: string;
  appointmentDate: string;
  doctorId: string;
  action: "created" | "status-updated" | "payment-updated";
};

type Subscriber = (change: AppointmentChange) => void;
/** Called when the shared connection drops; changes may have been missed. */
type LostHandler = () => void;

/**
 * Appointment changes fan out through Postgres LISTEN/NOTIFY so every server
 * instance (Vercel functions, replicas) sees every change. Each instance keeps
 * one listening connection, shared by all of its open SSE streams.
 */
const CHANNEL = "appointment_changes";
const IDLE_DISCONNECT_MS = 30_000;
const actions = new Set<AppointmentChange["action"]>(["created", "status-updated", "payment-updated"]);

type ListenerState = {
  subscribers: Map<Subscriber, LostHandler>;
  client?: Client;
  connecting?: Promise<void>;
  idleTimer?: ReturnType<typeof setTimeout>;
};

const globalForAppointmentEvents = globalThis as typeof globalThis & {
  appointmentEventListener?: ListenerState;
};

function state(): ListenerState {
  return (globalForAppointmentEvents.appointmentEventListener ??= { subscribers: new Map() });
}

/** LISTEN needs a session, so it must bypass Neon's transaction-mode pooler. */
function listenConnectionString() {
  const direct = process.env.DIRECT_URL;
  if (direct) return direct;
  const pooled = process.env.DATABASE_URL;
  if (!pooled) throw new Error("DIRECT_URL or DATABASE_URL must be configured for appointment events.");
  return pooled.replace("-pooler.", ".");
}

export function parseAppointmentChange(payload: string | undefined): AppointmentChange | null {
  if (!payload) return null;
  try {
    const value = JSON.parse(payload) as Partial<AppointmentChange>;
    if (
      typeof value.appointmentId === "string" &&
      typeof value.appointmentDate === "string" &&
      typeof value.doctorId === "string" &&
      typeof value.action === "string" &&
      actions.has(value.action)
    ) {
      return { appointmentId: value.appointmentId, appointmentDate: value.appointmentDate, doctorId: value.doctorId, action: value.action };
    }
  } catch {
    // Ignore a malformed notification.
  }
  return null;
}

function dispatch(change: AppointmentChange) {
  for (const subscriber of state().subscribers.keys()) {
    try {
      subscriber(change);
    } catch (error) {
      console.error("Appointment event subscriber failed:", error);
    }
  }
}

function closeClient(client: Client) {
  client.removeAllListeners();
  client.on("error", () => {});
  void client.end().catch(() => {});
}

/** Streams cannot know what they missed, so end them; browsers reconnect and refetch. */
function connectionLost(client: Client) {
  const current = state();
  if (current.client !== client) return;
  current.client = undefined;
  closeClient(client);
  const lostHandlers = [...current.subscribers.values()];
  current.subscribers.clear();
  for (const onLost of lostHandlers) {
    try {
      onLost();
    } catch (error) {
      console.error("Appointment event lost handler failed:", error);
    }
  }
}

function ensureListening(): Promise<void> {
  const current = state();
  if (current.client) return Promise.resolve();
  if (current.connecting) return current.connecting;

  const client = new Client({ connectionString: listenConnectionString() });
  current.connecting = (async () => {
    try {
      client.on("notification", (message) => {
        if (message.channel !== CHANNEL) return;
        const change = parseAppointmentChange(message.payload);
        if (change) dispatch(change);
      });
      client.on("error", (error) => {
        console.error("Appointment event listener lost its connection:", error);
        connectionLost(client);
      });
      client.on("end", () => connectionLost(client));
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      current.client = client;
      if (current.subscribers.size === 0) scheduleIdleDisconnect();
    } catch (error) {
      closeClient(client);
      throw error;
    } finally {
      current.connecting = undefined;
    }
  })();
  return current.connecting;
}

/** Release the connection when no stream needs it, so the database can scale to zero. */
function scheduleIdleDisconnect() {
  const current = state();
  if (current.idleTimer) clearTimeout(current.idleTimer);
  current.idleTimer = setTimeout(() => {
    current.idleTimer = undefined;
    const client = current.client;
    if (current.subscribers.size === 0 && client) {
      current.client = undefined;
      closeClient(client);
    }
  }, IDLE_DISCONNECT_MS);
}

/**
 * Broadcast a committed change to every instance. Delivery is best effort:
 * the mutation has already succeeded, so a failure is logged, not thrown.
 * Await it in route handlers; serverless instances may freeze after responding.
 */
export async function publishAppointmentChange(change: AppointmentChange) {
  try {
    await prisma.$executeRaw`SELECT pg_notify(${CHANNEL}, ${JSON.stringify(change)})`;
  } catch (error) {
    console.error("Publish appointment change failed:", error);
  }
}

/**
 * Subscribe this process to appointment changes. Resolves with an unsubscribe
 * function once the listener is connected, so later changes are not missed.
 * Rejects if the database connection cannot be opened.
 */
export async function subscribeToAppointmentChanges(subscriber: Subscriber, onLost: LostHandler) {
  const current = state();
  current.subscribers.set(subscriber, onLost);
  if (current.idleTimer) {
    clearTimeout(current.idleTimer);
    current.idleTimer = undefined;
  }

  const unsubscribe = () => {
    if (current.subscribers.delete(subscriber) && current.subscribers.size === 0) scheduleIdleDisconnect();
  };

  try {
    await ensureListening();
  } catch (error) {
    unsubscribe();
    throw error;
  }
  return unsubscribe;
}
