"use client";

import { useEffect } from "react";

export type AppointmentChangeEvent =
  | {
      appointmentId: string;
      appointmentDate: string;
      doctorId: string;
      action: "created" | "status-updated" | "payment-updated";
    }
  /** The stream (re)connected; changes may have been missed, so refetch everything shown. */
  | { action: "resync" };

export const appointmentChangedEventName = "kidokids:appointment-changed";

function dispatchChange(change: AppointmentChangeEvent) {
  window.dispatchEvent(new CustomEvent<AppointmentChangeEvent>(appointmentChangedEventName, { detail: change }));
}

export function AppointmentRealtimeListener() {
  useEffect(() => {
    const events = new EventSource("/api/events/appointments");
    const onAppointment = (message: MessageEvent<string>) => {
      try {
        dispatchChange(JSON.parse(message.data) as AppointmentChangeEvent);
      } catch {
        // Ignore a malformed event and leave EventSource to reconnect if needed.
      }
    };
    // The server sends "ready" once it is listening, on the first connection and
    // after every reconnect, so a refetch then cannot miss a change.
    const onReady = () => dispatchChange({ action: "resync" });

    events.addEventListener("appointment", onAppointment);
    events.addEventListener("ready", onReady);
    return () => {
      events.removeEventListener("appointment", onAppointment);
      events.removeEventListener("ready", onReady);
      events.close();
    };
  }, []);

  return null;
}
