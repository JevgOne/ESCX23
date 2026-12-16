import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { db } from '@/lib/db';
import { getSharedAccessToken } from '@/lib/gcal';
import { requireBooking } from '@/lib/auth';
import { encrypt, hmacSearch } from '@/lib/crypto';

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

    // Load all existing clients + phone HMACs for dedup
    const allClients = await db.execute(
      `SELECT id, client_number, nickname, phone_hmac FROM booking_clients`
    );
    const clientMap = new Map<string, number>();
    const existingHmacs = new Set<string>();
    for (const row of allClients.rows) {
      const id = Number(row.id);
      if (row.nickname) clientMap.set(normalize(String(row.nickname)), id);
      if (row.client_number) clientMap.set(normalize(String(row.client_number)), id);
      if (row.phone_hmac) existingHmacs.add(String(row.phone_hmac));
    }

    // Get max LG- number for new client_numbers
    const maxRes = await db.execute(
      "SELECT MAX(CAST(REPLACE(client_number, 'LG-', '') AS INTEGER)) AS max_num FROM booking_clients WHERE client_number LIKE 'LG-%'"
    );
    let nextNum = Number(maxRes.rows[0]?.max_num ?? 0) + 1;

    // Split contacts into "new" (to create) and "existing" (to update phone)
    const toCreate: Array<{ name: string; phone: string | null }> = [];
    const toUpdatePhone: Array<{ id: number; phone: string }> = [];
    let skipped = 0;
    const seenNormalized = new Set<string>();

    for (const contact of page.contacts) {
      if (!contact.name) { skipped++; continue; }

      const norm = normalize(contact.name);
      if (seenNormalized.has(norm)) { skipped++; continue; }
      seenNormalized.add(norm);

      // Skip if phone already exists in DB
      if (contact.phone) {
        const hmac = hmacSearch(contact.phone.replace(/[\s\-\(\)]/g, ''));
        if (existingHmacs.has(hmac)) { skipped++; continue; }
      }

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

    // CREATE new clients with proper encryption
    let created = 0;
    for (const c of toCreate) {
      try {
        const clientNumber = `LG-${nextNum}`;
        const deepLinkToken = crypto.randomBytes(8).toString('hex');
        nextNum++;

        let phoneEncrypted: string | null = null;
        let phoneHmac: string | null = null;
        if (c.phone) {
          const cleanPhone = c.phone.replace(/[\s\-\(\)]/g, '');
          phoneEncrypted = encrypt(cleanPhone);
          phoneHmac = hmacSearch(cleanPhone);
          existingHmacs.add(phoneHmac);
        }

        await db.execute({
          sql: `INSERT INTO booking_clients (
            client_number, nickname, phone_encrypted, phone_hmac,
            deep_link_token, source, trust_level, trust_score,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'google_contacts', 'new', 100, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          args: [clientNumber, c.name, phoneEncrypted, phoneHmac, deepLinkToken],
        });
        created++;
      } catch { /* skip duplicates */ }
    }

    // UPDATE phones for existing clients (encrypted)
    let updated = 0;
    for (const u of toUpdatePhone) {
      try {
        const cleanPhone = u.phone.replace(/[\s\-\(\)]/g, '');
        const enc = encrypt(cleanPhone);
        const hmac = hmacSearch(cleanPhone);
        const r = await db.execute({
          sql: `UPDATE booking_clients SET phone_encrypted = ?, phone_hmac = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND phone_hmac IS NULL`,
          args: [enc, hmac, u.id],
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
