import assert from "node:assert/strict";
import { afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";

let testing: typeof import("@testing-library/react");
let FollowUpSlotPicker: typeof import("../src/components/doctors/follow-up-slot-picker").FollowUpSlotPicker;
const originalFetch = globalThis.fetch;

before(async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
  testing = await import("@testing-library/react");
  ({ FollowUpSlotPicker } = await import("../src/components/doctors/follow-up-slot-picker"));
});

afterEach(() => {
  testing.cleanup();
  globalThis.fetch = originalFetch;
});

test("follow-up slots exclude the doctor's bookings and hours off, and fill the submitted fields", async () => {
  const requests: { url: string; resolve: (response: Response) => void }[] = [];
  globalThis.fetch = (url) => new Promise<Response>((resolve) => { requests.push({ url: String(url), resolve }); });
  const view = testing.render(<form><FollowUpSlotPicker initialDate="2099-03-02" /></form>);
  assert.equal(requests[0].url, "/api/appointments?date=2099-03-02");
  await testing.act(async () => requests[0].resolve(Response.json({
    appointments: [
      { startTime: "09:30", endTime: "10:00", status: "BOOKED" },
      { startTime: "10:00", endTime: "10:30", status: "CANCELLED" },
    ],
    workingHours: { configured: true, windows: [{ startTime: "09:00", endTime: "11:00" }] },
  })));

  const slot = (name: string) => view.getByRole("button", { name }) as HTMLButtonElement;
  assert.equal(view.queryByRole("button", { name: /^08:30/ }), null, "hours off are not offered");
  assert.equal(slot("09:30 боломжгүй").disabled, true);
  assert.equal(slot("10:00 сонгох").disabled, false, "a cancelled booking frees its slot");
  assert.equal(view.queryByRole("button", { name: /^11:00/ }), null);
  const field = (name: string) => view.container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value;
  assert.equal(field("startTime"), "", "nothing is chosen for the doctor");
  testing.fireEvent.click(slot("10:30 сонгох"));
  assert.equal(field("appointmentDate"), "2099-03-02");
  assert.equal(field("startTime"), "10:30");
  assert.equal(field("endTime"), "11:00");
});

test("a day off is explained instead of offering slots", async () => {
  const requests: { resolve: (response: Response) => void }[] = [];
  globalThis.fetch = () => new Promise<Response>((resolve) => { requests.push({ resolve }); });
  const view = testing.render(<FollowUpSlotPicker initialDate="2099-03-01" />);
  await testing.act(async () => requests[0].resolve(Response.json({ appointments: [], workingHours: { configured: true, windows: [] } })));
  assert.ok(view.getByText(/Энэ өдөр ажиллахгүй/));
  assert.equal(view.queryAllByRole("button", { name: /сонгох$/ }).length, 0);
});
