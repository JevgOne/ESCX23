import { db } from './db';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/contacts.readonly',
];
const TIMEZONE = 'Europe/Prague';

function getClientId(): string {
  return (process.env.GOOGLE_CLIENT_ID ?? '').replace(/\\n|\n/g, '').trim();
}

function getClientSecret(): string {
  return (process.env.GOOGLE_CLIENT_SECRET ?? '').replace(/\\n|\n/g, '').trim();
}

function getRedirectUri(): string {
  return (process.env.GOOGLE_REDIRECT_URI ?? 'http://localhost:3000/api/gcal/callback').replace(/\\n|\n/g, '').trim();
}

// --- OAuth helpers ---

export function getGCalAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: getClientId(),
    redirect_uri: getRedirectUri(),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

interface GCalTokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  scope: string;
}

export async function exchangeCodeForTokens(code: string): Promise<GCalTokens> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: getClientId(),
      client_secret: getClientSecret(),
      redirect_uri: getRedirectUri(),
      grant_type: 'authorization_code',
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${text}`);
  }

  return res.json() as Promise<GCalTokens>;
}

async function refreshAccessToken(refreshToken: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: getClientId(),
      client_secret: getClientSecret(),
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token refresh failed: ${res.status} ${text}`);
  }

  return res.json() as Promise<{ access_token: string; expires_in: number }>;
}

// --- Token management ---

export async function getValidAccessTokenByGirl(girlId: number): Promise<string | null> {
  // First try per-girl token (legacy)
  const result = await db.execute({
    sql: `SELECT access_token, refresh_token, expires_at FROM google_calendar_tokens WHERE girl_id = ?`,
    args: [girlId],
  });

  if (result.rows.length > 0) {
    const row = result.rows[0];
    const expiresAt = new Date(String(row.expires_at));
    const bufferMs = 5 * 60 * 1000;

    if (expiresAt.getTime() > Date.now() + bufferMs) {
      return String(row.access_token);
    }

    try {
      const refreshed = await refreshAccessToken(String(row.refresh_token));
      const newExpiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();

      await db.execute({
        sql: `UPDATE google_calendar_tokens
              SET access_token = ?, expires_at = ?, updated_at = CURRENT_TIMESTAMP
              WHERE girl_id = ?`,
        args: [refreshed.access_token, newExpiresAt, girlId],
      });

      return refreshed.access_token;
    } catch (e) {
      console.error('[gcal] Per-girl token refresh failed for girl', girlId, ':', e);
      return null;
    }
  }

  // Fallback: shared account token (always try — calendarId selection handled by getGirlCalendarId)
  const shared = await getSharedAccessToken();
  if (shared) {
    console.log(`[gcal] Using shared token for girl ${girlId}`);
    return shared.token;
  }

  console.log(`[gcal] No token available for girl ${girlId} (no per-girl token, no shared token)`);
  return null;
}

export async function getGirlCalendarId(girlId: number): Promise<string> {
  const result = await db.execute({
    sql: `SELECT gcal_calendar_id FROM girls WHERE id = ? AND gcal_calendar_id IS NOT NULL`,
    args: [girlId],
  });
  if (result.rows.length > 0 && result.rows[0].gcal_calendar_id) {
    return String(result.rows[0].gcal_calendar_id);
  }

  // Legacy: check google_calendar_tokens.calendar_id
  const legacy = await db.execute({
    sql: `SELECT calendar_id FROM google_calendar_tokens WHERE girl_id = ?`,
    args: [girlId],
  });
  if (legacy.rows.length > 0 && legacy.rows[0].calendar_id) {
    return String(legacy.rows[0].calendar_id);
  }

  return 'primary';
}

// --- List calendars in account ---

export interface GCalCalendarInfo {
  id: string;
  summary: string;
  primary: boolean;
  backgroundColor?: string;
}

export async function listCalendars(accessToken: string): Promise<GCalCalendarInfo[]> {
  const res = await fetch(
    `${GOOGLE_CALENDAR_API}/users/me/calendarList`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );

  if (!res.ok) {
    throw new Error(`Calendar list failed: ${res.status}`);
  }

  const data = await res.json() as { items?: Array<Record<string, unknown>> };
  return (data.items ?? []).map((item) => ({
    id: String(item.id),
    summary: String(item.summary ?? ''),
    primary: Boolean(item.primary),
    backgroundColor: item.backgroundColor ? String(item.backgroundColor) : undefined,
  }));
}

// --- Token management (shared account) ---

export async function getSharedAccessToken(): Promise<{ token: string; userId: number } | null> {
  // Try new gcal_shared_token table first (no FK issues)
  try {
    const shared = await db.execute({
      sql: `SELECT user_id, access_token, refresh_token, expires_at FROM gcal_shared_token WHERE id = 1`,
      args: [],
    });
    if (shared.rows.length > 0) {
      const row = shared.rows[0];
      const userId = Number(row.user_id);
      const expiresAt = new Date(String(row.expires_at));
      if (expiresAt.getTime() > Date.now() + 5 * 60 * 1000) {
        return { token: String(row.access_token), userId };
      }
      // Refresh
      if (!row.refresh_token) {
        console.error('[gcal] Shared token has no refresh_token — re-auth required');
        return null;
      }
      try {
        const refreshed = await refreshAccessToken(String(row.refresh_token));
        const newExpiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
        await db.execute({
          sql: `UPDATE gcal_shared_token SET access_token = ?, expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
          args: [refreshed.access_token, newExpiresAt],
        });
        return { token: refreshed.access_token, userId };
      } catch (e) {
        console.error('[gcal] Shared token refresh failed:', e);
        return null;
      }
    }
  } catch { /* table may not exist yet — fall through to legacy */ }

  // Fallback: legacy google_calendar_tokens table
  const result = await db.execute({
    sql: `SELECT user_id, access_token, refresh_token, expires_at
          FROM google_calendar_tokens
          ORDER BY updated_at DESC LIMIT 1`,
    args: [],
  });

  if (result.rows.length === 0) return null;

  const row = result.rows[0];
  const userId = Number(row.user_id);
  const expiresAt = new Date(String(row.expires_at));

  if (expiresAt.getTime() > Date.now() + 5 * 60 * 1000) {
    return { token: String(row.access_token), userId };
  }

  // Refresh
  try {
    const refreshed = await refreshAccessToken(String(row.refresh_token));
    const newExpiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
    await db.execute({
      sql: `UPDATE google_calendar_tokens
            SET access_token = ?, expires_at = ?, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ?`,
      args: [refreshed.access_token, newExpiresAt, userId],
    });
    return { token: refreshed.access_token, userId };
  } catch {
    return null;
  }
}

// --- Calendar event reading ---

export interface GCalEvent {
  id: string;
  summary: string;
  start: string;    // ISO datetime or date
  end: string;      // ISO datetime or date
  allDay: boolean;
  location?: string;
  status: string;   // confirmed / tentative / cancelled
}

export async function getUpcomingEvents(
  accessToken: string,
  calendarId: string = 'primary',
  days: number = 14,
): Promise<GCalEvent[]> {
  const now = new Date();
  const timeMax = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: timeMax.toISOString(),
    timeZone: TIMEZONE,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '50',
  });

  const res = await fetch(
    `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );

  if (!res.ok) {
    throw new Error(`Calendar API error: ${res.status}`);
  }

  const data = await res.json() as { items?: Array<Record<string, unknown>> };
  const items = data.items ?? [];

  return items
    .filter((item) => item.status !== 'cancelled')
    .map((item) => {
      const startObj = item.start as Record<string, string> | undefined;
      const endObj = item.end as Record<string, string> | undefined;
      const allDay = Boolean(startObj?.date);

      return {
        id: String(item.id),
        summary: String(item.summary ?? '(bez názvu)'),
        start: allDay ? String(startObj!.date) : String(startObj?.dateTime ?? ''),
        end: allDay ? String(endObj!.date) : String(endObj?.dateTime ?? ''),
        allDay,
        location: item.location ? String(item.location) : undefined,
        status: String(item.status ?? 'confirmed'),
      };
    });
}

// --- Calendar event writing ---

export async function createCalendarEvent(
  accessToken: string,
  params: {
    summary: string;
    description?: string;
    startDateTime: string; // ISO or YYYY-MM-DDTHH:MM:SS
    endDateTime: string;
    location?: string;
  },
  calendarId: string = 'primary',
): Promise<string> {
  const body = {
    summary: params.summary,
    description: params.description,
    start: { dateTime: params.startDateTime, timeZone: TIMEZONE },
    end: { dateTime: params.endDateTime, timeZone: TIMEZONE },
    location: params.location,
    reminders: { useDefault: false },
  };

  const res = await fetch(
    `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Create event failed: ${res.status} ${text}`);
  }

  const data = await res.json() as { id: string };
  return data.id;
}

export async function updateCalendarEvent(
  accessToken: string,
  eventId: string,
  params: {
    summary?: string;
    description?: string;
    startDateTime?: string;
    endDateTime?: string;
    location?: string;
    status?: 'confirmed' | 'cancelled';
  },
  calendarId: string = 'primary',
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (params.summary !== undefined) body.summary = params.summary;
  if (params.description !== undefined) body.description = params.description;
  if (params.startDateTime) body.start = { dateTime: params.startDateTime, timeZone: TIMEZONE };
  if (params.endDateTime) body.end = { dateTime: params.endDateTime, timeZone: TIMEZONE };
  if (params.location !== undefined) body.location = params.location;
  if (params.status) body.status = params.status;

  const res = await fetch(
    `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Update event failed: ${res.status} ${text}`);
  }
}

export async function deleteCalendarEvent(
  accessToken: string,
  eventId: string,
  calendarId: string = 'primary',
): Promise<void> {
  const res = await fetch(
    `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );

  // 410 Gone = already deleted, that's OK
  if (!res.ok && res.status !== 410) {
    const text = await res.text();
    throw new Error(`Delete event failed: ${res.status} ${text}`);
  }
}

// --- Incremental sync (using syncToken) ---

export interface GCalSyncResult {
  events: GCalEvent[];
  deletedIds: string[];
  nextSyncToken: string | null;
}

export async function incrementalSync(
  accessToken: string,
  syncToken: string | null,
  calendarId: string = 'primary',
): Promise<GCalSyncResult> {
  const events: GCalEvent[] = [];
  const deletedIds: string[] = [];
  let pageToken: string | null = null;
  let nextSyncToken: string | null = null;

  do {
    const params = new URLSearchParams({ maxResults: '100' });
    if (syncToken) {
      params.set('syncToken', syncToken);
    } else {
      // Full sync — get events from past 7 days forward (catches missed events)
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      params.set('timeMin', sevenDaysAgo.toISOString());
      params.set('timeZone', TIMEZONE);
      params.set('singleEvents', 'true');
    }
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetch(
      `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );

    if (res.status === 410) {
      // Sync token expired — need full sync
      return incrementalSync(accessToken, null, calendarId);
    }
    if (!res.ok) {
      throw new Error(`Sync failed: ${res.status}`);
    }

    const data = await res.json() as {
      items?: Array<Record<string, unknown>>;
      nextPageToken?: string;
      nextSyncToken?: string;
    };

    for (const item of data.items ?? []) {
      if (String(item.status) === 'cancelled') {
        deletedIds.push(String(item.id));
      } else {
        const startObj = item.start as Record<string, string> | undefined;
        const endObj = item.end as Record<string, string> | undefined;
        const allDay = Boolean(startObj?.date);
        events.push({
          id: String(item.id),
          summary: String(item.summary ?? '(bez názvu)'),
          start: allDay ? String(startObj!.date) : String(startObj?.dateTime ?? ''),
          end: allDay ? String(endObj!.date) : String(endObj?.dateTime ?? ''),
          allDay,
          location: item.location ? String(item.location) : undefined,
          status: String(item.status ?? 'confirmed'),
        });
      }
    }

    pageToken = data.nextPageToken ?? null;
    if (data.nextSyncToken) nextSyncToken = data.nextSyncToken;
  } while (pageToken);

  return { events, deletedIds, nextSyncToken };
}

// --- Watch calendar for push notifications ---

export async function watchCalendar(
  accessToken: string,
  girlId: number,
  calendarId: string = 'primary',
): Promise<{ channelId: string; resourceId: string; expiration: string } | null> {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'https://lovelygirls.cz';
  const webhookUrl = `${baseUrl}/api/webhooks/gcal`;
  const channelId = `gcal-girl-${girlId}`;
  // Watch expires in 7 days (Google max for calendar is ~30 days)
  const expiration = Date.now() + 7 * 24 * 60 * 60 * 1000;

  try {
    const res = await fetch(
      `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/watch`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: channelId,
          type: 'web_hook',
          address: webhookUrl,
          expiration,
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      console.error(`[gcal] Watch setup failed for girl ${girlId}: ${res.status} ${text}`);
      return null;
    }

    const data = await res.json() as { id: string; resourceId: string; expiration: string };

    // Save watch state
    await db.execute({
      sql: `INSERT INTO gcal_sync_state (girl_id, watch_channel_id, watch_resource_id, watch_expires_at, last_sync_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(girl_id) DO UPDATE SET
              watch_channel_id = excluded.watch_channel_id,
              watch_resource_id = excluded.watch_resource_id,
              watch_expires_at = excluded.watch_expires_at,
              last_sync_at = CURRENT_TIMESTAMP`,
      args: [girlId, data.id, data.resourceId, new Date(Number(data.expiration)).toISOString()],
    });

    return { channelId: data.id, resourceId: data.resourceId, expiration: data.expiration };
  } catch (e) {
    console.error(`[gcal] Watch setup error for girl ${girlId}:`, e);
    return null;
  }
}

// --- Push booking to girl's Google Calendar ---

export async function pushBookingToGCal(params: {
  girlId: number;
  bookingId: number;
  clientNickname: string;
  date: string;        // YYYY-MM-DD
  startTime: string;   // HH:MM
  endTime: string;     // HH:MM
  durationMinutes: number;
  locationName?: string;
}): Promise<string | null> {
  const accessToken = await getValidAccessTokenByGirl(params.girlId);
  if (!accessToken) {
    console.warn(`[gcal] No access token for girl ${params.girlId} — skipping GCal push`);
    return null;
  }

  // Use per-girl calendar ID instead of default 'primary'
  const calendarId = await getGirlCalendarId(params.girlId);

  try {
    const startDT = `${params.date}T${params.startTime}:00`;
    const endDT = `${params.date}T${params.endTime}:00`;

    const eventId = await createCalendarEvent(accessToken, {
      summary: `Rezervace: ${params.clientNickname}`,
      description: `Booking #${params.bookingId}\n${params.durationMinutes} min\nVytvořeno přes LovelyGirls`,
      startDateTime: startDT,
      endDateTime: endDT,
      location: params.locationName,
    }, calendarId);

    // Save google_event_id AND calendar_id to booking for correct deletion later
    await db.execute({
      sql: `UPDATE bookings_v2 SET google_event_id = ?, google_calendar_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [eventId, calendarId, params.bookingId],
    });

    return eventId;
  } catch (e) {
    console.error(`[gcal] Push booking #${params.bookingId} to GCal failed:`, e);
    return null;
  }
}

// --- Remove booking from girl's Google Calendar ---

export async function removeBookingFromGCal(bookingId: number): Promise<void> {
  const result = await db.execute({
    sql: `SELECT b.girl_id, b.google_event_id, b.google_calendar_id FROM bookings_v2 b WHERE b.id = ? AND b.google_event_id IS NOT NULL`,
    args: [bookingId],
  });

  if (result.rows.length === 0) return;

  const girlId = Number(result.rows[0].girl_id);
  const eventId = String(result.rows[0].google_event_id);
  // Use stored calendar_id, fallback to per-girl lookup, then 'primary'
  const calendarId = result.rows[0].google_calendar_id
    ? String(result.rows[0].google_calendar_id)
    : await getGirlCalendarId(girlId);
  const accessToken = await getValidAccessTokenByGirl(girlId);
  if (!accessToken) return;

  try {
    await deleteCalendarEvent(accessToken, eventId, calendarId);
    await db.execute({
      sql: `UPDATE bookings_v2 SET google_event_id = NULL, google_calendar_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [bookingId],
    });
  } catch (e) {
    console.error(`[gcal] Remove booking #${bookingId} from GCal failed:`, e);
  }
}

// --- Sync booking status back to GCal ---

export async function syncBookingStatusToGCal(bookingId: number, newStatus: string): Promise<void> {
  try {
    const res = await db.execute({
      sql: `SELECT b.girl_id, b.google_event_id, b.google_calendar_id,
                   COALESCE(bc.nickname, 'Klient') AS client_nickname
            FROM bookings_v2 b
            LEFT JOIN booking_clients bc ON bc.id = b.client_id
            WHERE b.id = ? AND b.google_event_id IS NOT NULL`,
      args: [bookingId],
    });
    if (res.rows.length === 0) return;

    const row = res.rows[0];
    const girlId = Number(row.girl_id);
    const eventId = String(row.google_event_id);
    const calId = row.google_calendar_id ? String(row.google_calendar_id) : await getGirlCalendarId(girlId);
    const clientName = String(row.client_nickname);

    const token = await getValidAccessTokenByGirl(girlId);
    if (!token) return;

    const statusSummaryMap: Record<string, string> = {
      in_progress: `👍 ${clientName}`,
      completed: `✅ ${clientName}`,
      no_show: `👎 ${clientName}`,
      confirmed: `✓ ${clientName}`,
    };

    const summary = statusSummaryMap[newStatus];
    if (summary) {
      await updateCalendarEvent(token, eventId, { summary }, calId);
      console.log(`[gcal] Updated event for booking #${bookingId}: ${newStatus} → "${summary}"`);
    }
    // cancelled/declined handled by removeBookingFromGCal()
  } catch (e) {
    console.error(`[gcal] syncBookingStatusToGCal failed for booking #${bookingId}:`, e);
  }
}

// --- Google Contacts (People API) ---

export interface GoogleContact {
  name: string;
  phone: string | null;
  email: string | null;
}

export async function fetchGoogleContacts(accessToken: string): Promise<GoogleContact[]> {
  const contacts: GoogleContact[] = [];

  // Helper to parse person entries from People API responses
  function parsePeople(people: Array<{
    names?: Array<{ displayName?: string }>;
    phoneNumbers?: Array<{ value?: string }>;
    emailAddresses?: Array<{ value?: string }>;
  }>) {
    for (const person of people) {
      const name = person.names?.[0]?.displayName;
      if (!name) continue;
      contacts.push({
        name: name.trim(),
        phone: person.phoneNumbers?.[0]?.value?.trim() ?? null,
        email: person.emailAddresses?.[0]?.value?.trim() ?? null,
      });
    }
  }

  // 1) Fetch "My Contacts" (connections)
  let pageToken: string | null = null;
  do {
    const params = new URLSearchParams({
      personFields: 'names,phoneNumbers,emailAddresses',
      pageSize: '1000',
      sortOrder: 'LAST_NAME_ASCENDING',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetch(
      `https://people.googleapis.com/v1/people/me/connections?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Google Contacts API error (connections): ${res.status} ${text}`);
    }

    const data = await res.json() as {
      connections?: Array<{
        names?: Array<{ displayName?: string }>;
        phoneNumbers?: Array<{ value?: string }>;
        emailAddresses?: Array<{ value?: string }>;
      }>;
      nextPageToken?: string;
    };

    parsePeople(data.connections ?? []);
    pageToken = data.nextPageToken ?? null;
  } while (pageToken);

  // Note: "Other Contacts" (otherContacts) skipped — they're auto-saved from Gmail,
  // not real clients. Would add thousands of entries and cause timeouts.

  return contacts;
}
