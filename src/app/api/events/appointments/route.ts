import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { canAccessAppointmentData } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { subscribeToAppointmentChanges } from "@/lib/appointment-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Serverless functions have a hard time limit. The stream ends itself before
// it and EventSource reconnects, then the browser refetches what it shows.
export const maxDuration = 300;
const STREAM_LIFETIME_MS = 270_000;
const HEARTBEAT_MS = 25_000;
const RECONNECT_DELAY_MS = 3_000;

const encoder = new TextEncoder();

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!canAccessAppointmentData(user.role)) return NextResponse.json({ error: "Мэдээлэлд хандах эрхгүй байна." }, { status: 403 });

  let unsubscribe = () => {};
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let lifetime: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const cleanup = () => {
    closed = true;
    unsubscribe();
    if (heartbeat) clearInterval(heartbeat);
    if (lifetime) clearTimeout(lifetime);
  };
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const close = () => {
        if (closed) return;
        cleanup();
        try {
          controller.close();
        } catch {
          // The client already disconnected.
        }
      };
      const send = (event: string, payload: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
      };

      // A manager can become a nurse while this connection is open. Recheck
      // the account before delivering data, not only when opening the stream.
      const sendAuthorized = async (payload?: unknown) => {
        if (closed) return;
        try {
          const current = await prisma.user.findUnique({
            where: { id: user.id },
            select: { role: true, isActive: true, sessionVersion: true },
          });
          if (closed) return;
          if (!current?.isActive || current.sessionVersion !== (user.sessionVersion ?? 0) || !canAccessAppointmentData(current.role)) {
            close();
            return;
          }
          if (payload !== undefined) send("appointment", payload);
          else controller.enqueue(encoder.encode(": keep-alive\n\n"));
        } catch {
          close();
        }
      };

      controller.enqueue(encoder.encode(`retry: ${RECONNECT_DELAY_MS}\n\n`));
      try {
        const stop = await subscribeToAppointmentChanges((change) => { void sendAuthorized(change); }, close);
        if (closed) {
          stop();
          return;
        }
        unsubscribe = stop;
      } catch (error) {
        console.error("Appointment event stream could not subscribe:", error);
        close();
        return;
      }

      // Sent only after LISTEN is active, so the browser can safely refetch now.
      send("ready", { connectedAt: new Date().toISOString() });
      heartbeat = setInterval(() => { void sendAuthorized(); }, HEARTBEAT_MS);
      lifetime = setTimeout(close, STREAM_LIFETIME_MS);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}
