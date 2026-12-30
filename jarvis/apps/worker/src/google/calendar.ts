import type { CalendarEvent, Contact } from "../shared";
import { google } from "./oauth";

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
interface When { date?: string; dateTime?: string; timeZone?: string }
interface GoogleEvent { id: string; status?: string; summary?: string; start: When; end: When; location?: string; attendees?: { email: string; self?: boolean; responseStatus?: string }[]; htmlLink?: string; transparency?: string }

const toEvent = (e: GoogleEvent): CalendarEvent => ({
  id: e.id, title: e.summary ?? "(untitled)", start: e.start.dateTime ?? e.start.date ?? "", end: e.end.dateTime ?? e.end.date ?? "",
  allDay: !e.start.dateTime, location: e.location ?? "", attendees: (e.attendees ?? []).filter((a) => !a.self).map((a) => a.email), link: e.htmlLink ?? "", conflictsWith: [],
});

/** Marks timed events that overlap each other. All-day events never count as conflicts. */
export function markConflicts(events: CalendarEvent[]): CalendarEvent[] {
  const timed = events.filter((e) => !e.allDay);
  return events.map((e) => e.allDay ? e : {
    ...e, conflictsWith: timed.filter((o) => o.id !== e.id && Date.parse(o.start) < Date.parse(e.end) && Date.parse(e.start) < Date.parse(o.end)).map((o) => o.title),
  });
}

export async function listEvents(env: Env, userId: string, from: number, to: number, query?: string): Promise<CalendarEvent[]> {
  const q = new URLSearchParams({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "100", ...(query ? { q: query } : {}) });
  const { items = [] } = await google<{ items?: GoogleEvent[] }>(env, userId, "calendar", `${API}?${q}`);
  return markConflicts(items.filter((e) => e.status !== "cancelled" && !e.attendees?.some((a) => a.self && a.responseStatus === "declined")).map(toEvent));
}

export const getEvent = async (env: Env, userId: string, id: string) => toEvent(await google<GoogleEvent>(env, userId, "calendar", `${API}/${encodeURIComponent(id)}`));

export interface EventInput { title?: string; start?: string; end?: string; location?: string; description?: string; attendees?: string[] }
const toGoogle = (e: EventInput, timeZone: string) => {
  const when = (local?: string) => local && { dateTime: local.length === 16 ? `${local}:00` : local, timeZone };
  return { summary: e.title, location: e.location, description: e.description, start: when(e.start), end: when(e.end), attendees: e.attendees?.map((email) => ({ email })) };
};

export const createEvent = async (env: Env, userId: string, input: EventInput, timeZone: string) =>
  toEvent(await google<GoogleEvent>(env, userId, "calendar", `${API}?sendUpdates=all`, { method: "POST", json: toGoogle(input, timeZone) }));
export const updateEvent = async (env: Env, userId: string, id: string, input: EventInput, timeZone: string) =>
  toEvent(await google<GoogleEvent>(env, userId, "calendar", `${API}/${encodeURIComponent(id)}?sendUpdates=all`, { method: "PATCH", json: toGoogle(input, timeZone) }));
export const deleteEvent = (env: Env, userId: string, id: string) =>
  google<void>(env, userId, "calendar", `${API}/${encodeURIComponent(id)}?sendUpdates=all`, { method: "DELETE" });

interface Person { names?: { displayName?: string }[]; emailAddresses?: { value?: string }[]; phoneNumbers?: { canonicalForm?: string; value?: string }[] }
const toContact = (p: Person): Contact => ({
  name: p.names?.[0]?.displayName ?? "(no name)",
  emails: (p.emailAddresses ?? []).flatMap((e) => e.value ?? []), phones: (p.phoneNumbers ?? []).flatMap((n) => n.canonicalForm ?? n.value ?? []),
});

export async function searchContacts(env: Env, userId: string, query: string): Promise<Contact[]> {
  const mask = "names,emailAddresses,phoneNumbers";
  if (!query) {
    const q = new URLSearchParams({ personFields: mask, pageSize: "200", sortOrder: "FIRST_NAME_ASCENDING" });
    const { connections = [] } = await google<{ connections?: Person[] }>(env, userId, "contacts", `https://people.googleapis.com/v1/people/me/connections?${q}`);
    return connections.map(toContact);
  }
  const search = (text: string) => google<{ results?: { person: Person }[] }>(env, userId, "contacts", `https://people.googleapis.com/v1/people:searchContacts?${new URLSearchParams({ query: text, readMask: mask, pageSize: "15" })}`);
  await search(""); // Google asks for an empty warm-up request to refresh its search cache.
  return ((await search(query)).results ?? []).map((r) => toContact(r.person));
}
