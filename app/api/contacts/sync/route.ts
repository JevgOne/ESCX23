import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSharedAccessToken } from '@/lib/gcal';
import { requireBooking } from '@/lib/auth';

export const maxDuration = 60;

/** Normalize name for fuzzy matching: lowercase, no diacritics, O→0, no spaces */
function normalize(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/o/g, '0')
    .replace(/\s+/g, '')
    .trim();
}

interface GoogleContact {
  name: string;
  phone: string | null;
}

/** Fetch ONE page of Google Contacts (max 1000) */
async function fetchContactsPage(accessToken: string, pageToken?: string): Promise<{
  contacts: GoogleContact[];
  nextPageToken: string | null;
}> {
  const params = new URLSearchParams({
    personFields: 'names,phoneNumbers',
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
    throw new Error(`Google Contacts API error: ${res.status} ${text}`);
  }

  const data = await res.json() as {
    connections?: Array<{
      names?: Array<{ displayName?: string }>;
      phoneNumbers?: Array<{ value?: string }>;
    }>;
    nextPageToken?: string;
    totalPeople?: number;
  };

  const contacts: GoogleContact[] = [];
  for (const person of data.connections ?? []) {
    const name = person.names?.[0]?.displayName?.trim();
    if (!name) continue;
    contacts.push({
      name,
      phone: person.phoneNumbers?.[0]?.value?.trim() ?? null,
    });
  }

  return {
    contacts,
    nextPageToken: data.nextPageToken ?? null,
  };
}

export async function POST(request: NextRequest) {
  await requireBooking();

  try {
    const shared = await getSharedAccessToken();
    if (!shared) {
      return NextResponse.json({ error: 'Google ucet neni propojen' }, { status: 400 });
    }

    // Get pageToken from request body (progressive import)
    let pageToken: string | undefined;
    try {
      const body = await request.json();
      pageToken = body.pageToken ?? undefined;
    } catch { /* no body = first page */ }

    // Fetch ONE page of contacts
    let page;
    try {
      page = await fetchContactsPage(shared.token, pageToken);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Neznama chyba pri nacitani kontaktu';
      console.error('[contacts/sync] fetchContactsPage error:', message);
      return NextResponse.json({ error: message }, { status: 502 });
    }

    console.log(`[contacts/sync] Fetched page with ${page.contacts.length} contacts, hasMore: ${!!page.nextPageToken}`);

    // Load all existing clients in ONE query
    const allClients = await db.execute(
      `SELECT id, client_number, nickname FROM booking_clients`
    );
    const clientMap = new Map<string, number>();
    for (const row of allClients.rows) {
      const id = Number(row.id);
      if (row.nickname) clientMap.set(normalize(String(row.nickname)), id);
      if (row.client_number) clientMap.set(normalize(String(row.client_number)), id);
    }

    // Split contacts into "new" (to create) and "existing" (to update)
    const toCreate: Array<{ name: string; phone: string | null }> = [];
    const toUpdatePhone: Array<{ id: number; phone: string }> = [];
    let skipped = 0;
    const seenNormalized = new Set<string>();

    for (const contact of page.contacts) {
      if (!contact.name) { skipped++; continue; }

      const norm = normalize(contact.name);

      if (seenNormalized.has(norm)) { skipped++; continue; }
      seenNormalized.add(norm);

      const existingId = clientMap.get(norm);
      if (existingId) {
        if (contact.phone) {
          toUpdatePhone.push({ id: existingId, phone: contact.phone });
        } else {
          skipped++;
        }
      } else {
        toCreate.push({ name: contact.name, phone: contact.phone });
      }
    }

    // Batch CREATE in chunks of 50
    let created = 0;
    const CHUNK = 50;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const chunk = toCreate.slice(i, i + CHUNK);
      const placeholders = chunk.map(() => `(?, ?, ?, 'google_contacts', 'new', 100, CURRENT_TIMESTAMP)`).join(', ');
      const args: (string | null)[] = [];
      for (const c of chunk) {
        args.push(c.name, c.name, c.phone);
      }
      try {
        await db.execute({
          sql: `INSERT INTO booking_clients (client_number, nickname, phone, source, trust_level, trust_score, created_at)
                VALUES ${placeholders}`,
          args,
        });
        created += chunk.length;
      } catch {
        for (const c of chunk) {
          try {
            await db.execute({
              sql: `INSERT INTO booking_clients (client_number, nickname, phone, source, trust_level, trust_score, created_at)
                    VALUES (?, ?, ?, 'google_contacts', 'new', 100, CURRENT_TIMESTAMP)`,
              args: [c.name, c.name, c.phone],
            });
            created++;
          } catch { /* skip duplicates */ }
        }
      }
    }

    // Batch UPDATE phones
    let updated = 0;
    for (const u of toUpdatePhone) {
      try {
        const r = await db.execute({
          sql: `UPDATE booking_clients SET phone = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND (phone IS NULL OR phone = '')`,
          args: [u.phone, u.id],
        });
        if (r.rowsAffected > 0) updated++;
      } catch { /* skip */ }
    }

    console.log(`[contacts/sync] Page done: ${created} created, ${updated} updated, ${skipped} skipped`);

    return NextResponse.json({
      success: true,
      pageContacts: page.contacts.length,
      created,
      updated,
      skipped,
      nextPageToken: page.nextPageToken,
      hasMore: !!page.nextPageToken,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Neznama chyba';
    console.error('[contacts/sync] Unexpected error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
