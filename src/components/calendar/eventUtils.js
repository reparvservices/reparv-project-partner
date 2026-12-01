import { format, isValid, parse } from "date-fns";

// Same lists as the phone app's Create Event screen
export const EVENT_TYPES = ["Note", "Enquiry", "Meeting", "Site Visit", "Event", "Follow-up", "Inspection"];
export const REMINDERS = ["5 minutes before", "15 minutes before", "30 minutes before", "1 hour before", "1 day before"];

// Times are saved as text such as "10:30 AM" (the phone's format); <input type="time"> needs "10:30"
const convertTime = (value, to) => {
  if (!value) return "";
  for (const from of ["hh:mm a", "h:mm a", "HH:mm:ss", "HH:mm"]) {
    const d = parse(value, from, new Date());
    if (isValid(d)) return format(d, to);
  }
  return "";
};

export const toInputTime = (value) => convertTime(value, "HH:mm");
export const toSavedTime = (value) => convertTime(value, "hh:mm a");

export const toDateInput = (value) => (value ? format(new Date(value), "yyyy-MM-dd") : "");

export const timeRange = (event) =>
  [event.start_time, event.end_time].filter(Boolean).join(" – ") || "All day";

/** Shape an event like a meeting so the grid, day panel and mobile list can all show it */
export const eventToCalendarItem = (event) => ({
  type: "event",
  followupid: `event-${event.id}`,
  eventId: event.id,
  // Midday keeps the date on the same day when it is read in IST
  visitdate: event.event_date ? `${toDateInput(event.event_date)}T12:00:00` : null,
  visittime: timeRange(event),
  customer: event.title || event.note || "Event",
  remark: [event.event_type, event.location].filter(Boolean).join(" • "),
});
