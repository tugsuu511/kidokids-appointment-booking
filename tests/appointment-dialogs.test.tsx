import assert from "node:assert/strict";
import { afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";

import type { Appointment } from "../src/lib/appointments";

// Radix picks its layout-effect hook when its module loads, so the DOM must
// exist before the dialog components are imported.
let testing: typeof import("@testing-library/react");
let DailyAppointments: typeof import("../src/components/appointments/daily-appointments").DailyAppointments;
const originalFetch = globalThis.fetch;

const booking: Appointment = {
  id: "booking",
  appointmentDate: "2026-09-28T00:00:00.000Z",
  startTime: "09:00",
  endTime: "09:30",
  status: "BOOKED",
  patient: { id: "patient", registerNo: null, firstName: "Example", lastName: "Бат", phone: "", birthDate: null, gender: null, address: null, notes: null },
  doctor: { id: "doctor-uran", fullName: "Б. Уран" },
  service: { name: "Хүүхдийн эмчийн үзлэг" },
};

type PendingRequest = { url: string; method: string; body: RequestInit["body"]; resolve: (response: Response) => void };

before(async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    FormData: dom.window.FormData,
    CustomEvent: dom.window.CustomEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    MutationObserver: dom.window.MutationObserver,
    NodeFilter: dom.window.NodeFilter,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
  testing = await import("@testing-library/react");
  ({ DailyAppointments } = await import("../src/components/appointments/daily-appointments"));
});

afterEach(() => {
  testing.cleanup();
  globalThis.fetch = originalFetch;
});

function mockFetch() {
  const requests: PendingRequest[] = [];
  globalThis.fetch = (url, init) => new Promise<Response>((resolve) => {
    requests.push({ url: String(url), method: init?.method ?? "GET", body: init?.body, resolve });
  });
  return requests;
}

test("cancelling a booking asks for a reason and sends it with the status change", async () => {
  const requests = mockFetch();
  const view = testing.render(<DailyAppointments initialDate="2026-09-28" initialAppointments={[booking]} editable />);
  testing.fireEvent.change(view.getByLabelText("Захиалгын төлөв"), { target: { value: "CANCELLED" } });
  assert.equal(requests.length, 0, "choosing Cancelled must not cancel before a reason is given");

  const reason = await view.findByLabelText("Цуцалсан шалтгаан");
  testing.fireEvent.submit(reason.closest("form")!);
  assert.equal(requests.length, 0, "an empty reason is rejected");
  assert.match(view.getByRole("alert").textContent ?? "", /шалтгаан/);

  testing.fireEvent.change(reason, { target: { value: "Эцэг эх нь цуцалсан" } });
  testing.fireEvent.submit(reason.closest("form")!);
  const cancel = requests.at(-1)!;
  assert.equal(cancel.method, "PATCH");
  assert.deepEqual(JSON.parse(String(cancel.body)), { id: booking.id, status: "CANCELLED", cancellationReason: "Эцэг эх нь цуцалсан" });
  await testing.act(async () => cancel.resolve(Response.json({ appointment: { ...booking, status: "CANCELLED" } })));
  assert.equal(view.queryByLabelText("Цуцалсан шалтгаан"), null);
  assert.ok(view.getByText("Шалтгаан: Эцэг эх нь цуцалсан"));
});

test("rescheduling is offered only for bookings that have not been attended", () => {
  mockFetch();
  const arrived: Appointment = { ...booking, id: "arrived", status: "ARRIVED", startTime: "10:00", endTime: "10:30" };
  const view = testing.render(<DailyAppointments initialDate="2026-09-28" initialAppointments={[booking, arrived]} editable doctors={[{ id: "doctor-uran", label: "Б. Уран" }]} />);
  assert.equal(view.getAllByRole("button", { name: "Цаг шилжүүлэх" }).length, 1);
});

test("rescheduling hides out-of-hours and taken slots and sends the new time", async () => {
  const requests = mockFetch();
  const view = testing.render(<DailyAppointments initialDate="2026-09-28" initialAppointments={[booking]} editable doctors={[{ id: "doctor-uran", label: "Б. Уран" }]} />);
  testing.fireEvent.click(view.getByRole("button", { name: "Цаг шилжүүлэх" }));
  const availability = requests.at(-1)!;
  assert.equal(availability.url, "/api/appointments?doctorId=doctor-uran&date=2026-09-28");
  await testing.act(async () => availability.resolve(Response.json({
    appointments: [
      { id: booking.id, startTime: "09:00", endTime: "09:30", status: "BOOKED" },
      { id: "other", startTime: "10:00", endTime: "10:30", status: "CONFIRMED" },
    ],
    workingHours: { configured: true, windows: [{ startTime: "09:00", endTime: "12:00" }] },
  })));

  const slot = (name: string) => view.getByRole("button", { name }) as HTMLButtonElement;
  assert.equal(view.queryByRole("button", { name: /^08:30/ }), null, "times before working hours are not offered");
  assert.equal(slot("09:00 одоогийн цаг").disabled, true);
  assert.equal(slot("10:00 боломжгүй").disabled, true, "another booking");
  assert.equal(view.queryByRole("button", { name: /^12:00/ }), null, "times after working hours are not offered");
  testing.fireEvent.click(slot("11:30 сонгох"));
  const submit = view.getByRole("button", { name: "Шилжүүлэх" }) as HTMLButtonElement;
  assert.equal(submit.disabled, false);
  testing.fireEvent.submit(submit.closest("form")!);

  const save = requests.at(-1)!;
  assert.equal(save.method, "PATCH");
  assert.deepEqual(JSON.parse(String(save.body)), { action: "reschedule", id: booking.id, doctorId: "doctor-uran", appointmentDate: "2026-09-28", startTime: "11:30", endTime: "12:00" });
  await testing.act(async () => save.resolve(Response.json({ appointment: { ...booking, startTime: "11:30", endTime: "12:00" } })));
  assert.match(view.getByRole("status").textContent ?? "", /Цаг шилжлээ/);
});
