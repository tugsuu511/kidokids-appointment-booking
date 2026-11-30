import assert from "node:assert/strict";
import { test } from "node:test";

import {
  dayOfWeekForDate,
  describeWorkingHours,
  isWithinWorkingHours,
  validateScheduleWindows,
  workingHoursForDay,
  type ScheduleRow,
} from "../src/lib/schedule";

const rows: ScheduleRow[] = [
  { dayOfWeek: 1, startTime: "09:00", endTime: "13:00", isActive: true },
  { dayOfWeek: 1, startTime: "14:00", endTime: "18:00", isActive: true },
  { dayOfWeek: 0, startTime: "00:00", endTime: "00:00", isActive: false },
];

test("weekday follows the stored calendar day, not the server time zone", () => {
  assert.equal(dayOfWeekForDate("2026-11-30"), 1); // Monday
  assert.equal(dayOfWeekForDate("2026-12-06"), 0); // Sunday
});

test("a doctor without any schedule rows is not restricted", () => {
  const hours = workingHoursForDay([], 3);
  assert.equal(hours.configured, false);
  assert.equal(isWithinWorkingHours(hours, "03:00", "03:30"), true);
  assert.equal(describeWorkingHours(hours), "Хуваарь тохируулаагүй");
});

test("bookings must fit fully inside one working window", () => {
  const monday = workingHoursForDay(rows, 1);
  assert.equal(isWithinWorkingHours(monday, "09:00", "09:30"), true);
  assert.equal(isWithinWorkingHours(monday, "12:30", "13:00"), true);
  assert.equal(isWithinWorkingHours(monday, "12:30", "13:30"), false, "spanning the lunch break");
  assert.equal(isWithinWorkingHours(monday, "13:00", "13:30"), false);
  assert.equal(isWithinWorkingHours(monday, "08:30", "09:00"), false);
  assert.equal(describeWorkingHours(monday), "09:00–13:00, 14:00–18:00");
});

test("a configured day without active windows is a day off", () => {
  for (const day of [0, 2]) {
    const hours = workingHoursForDay(rows, day);
    assert.equal(hours.configured, true);
    assert.equal(isWithinWorkingHours(hours, "10:00", "10:30"), false);
    assert.equal(describeWorkingHours(hours), "Энэ өдөр ажиллахгүй");
  }
});

test("schedule windows are validated for order and overlap", () => {
  assert.equal(validateScheduleWindows([{ dayOfWeek: 1, startTime: "09:00", endTime: "18:00" }]), null);
  assert.match(validateScheduleWindows([{ dayOfWeek: 1, startTime: "18:00", endTime: "09:00" }]) ?? "", /Даваа/);
  assert.match(validateScheduleWindows([
    { dayOfWeek: 2, startTime: "09:00", endTime: "13:00" },
    { dayOfWeek: 2, startTime: "12:00", endTime: "15:00" },
  ]) ?? "", /давхцаж/);
  assert.equal(validateScheduleWindows([
    { dayOfWeek: 2, startTime: "09:00", endTime: "13:00" },
    { dayOfWeek: 2, startTime: "13:00", endTime: "15:00" },
  ]), null);
  assert.ok(validateScheduleWindows([{ dayOfWeek: 7, startTime: "09:00", endTime: "10:00" }]));
});
