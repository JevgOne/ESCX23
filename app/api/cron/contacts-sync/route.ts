import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { db } from '@/lib/db';
import { getSharedAccessToken } from '@/lib/gcal';
import { encrypt, hmacSearch } from '@/lib/crypto';
import { normalizeNickname } from '@/lib/gcal-client-match';

export const maxDuration = 120;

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

/**
 * Cron: every 15 minutes.
 * Syncs ALL Google Contacts → booking_clients.
 * Same matching logic as /api/contacts/sync but processes all pages automatically.
 */
export async function GET(request: Request) {
  const auth = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  try {
    const shared = await getSharedAccessToken();
    if (!shared) {
      console.log('[cron/contacts-sync] No shared Google account connected, skipping');
      return NextResponse.json({ skipped: true, reason: 'no_google_account' });
    }

    // Load all existing clients + phone HMACs for dedup
    const allClients = await db.execute(
      `SELECT id, client_number, nickname, nickname_normalized, phone_hmac FROM booking_clients`
    );
    const clientMap = new Map<string, number>();
    const normMap = new Map<string, number>();
    const existingHmacs = new Set<string>();

    for (const row of allClients.rows) {
      const id = Number(row.id);
      if (row.nickname) clientMap.set(normalizeNickname(String(row.nickname)), id);
      if (row.client_number) clientMap.set(normalizeNickname(String(row.client_number)), id);
      if (row.nickname_normalized) normMap.set(String(row.nickname_normalized), id);
      if (row.phone_hmac) existingHmacs.add(String(row.phone_hmac));
    }

    // Load client_contacts phone HMACs (catches TG clients who got phone via other channel)
    const ccHmacs = await db.execute(
      `SELECT value_hmac, client_id FROM client_contacts WHERE channel IN ('phone', 'whatsapp') AND value_hmac IS NOT NULL`
    );
    const contactPhoneMap = new Map<string, number>();
    for (const row of ccHmacs.rows) {
      contactPhoneMap.set(String(row.value_hmac), Number(row.client_id));
    }

    // Get max LG- number for new client_numbers
    const maxRes = await db.execute(
      "SELECT MAX(CAST(REPLACE(client_number, 'LG-', '') AS INTEGER)) AS max_num FROM booking_clients WHERE client_number LIKE 'LG-%'"
    );
    let nextNum = Number(maxRes.rows[0]?.max_num ?? 0) + 1;

    let totalContacts = 0;
    let totalCreated = 0;
    let totalUpdated = 0;
    let totalSkipped = 0;
    let pageCount = 0;
    let pageToken: string | undefined;
    const seenNormalized = new Set<string>();

    // Paginate through ALL contacts
    do {
      let page;
      try {
        page = await fetchContactsPage(shared.token, pageToken);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error fetching contacts';
        console.error(`[cron/contacts-sync] fetchContactsPage error on page ${pageCount + 1}:`, message);
        return NextResponse.json({ error: message, pageCount, totalCreated, totalUpdated, totalSkipped }, { status: 502 });
      }

      pageCount++;
      totalContacts += page.contacts.length;

      const toCreate: Array<{ name: string; phone: string | null }> = [];
      const toUpdatePhone: Array<{ id: number; phone: string }> = [];

      for (const contact of page.contacts) {
        if (!contact.name) { totalSkipped++; continue; }

        const norm = normalizeNickname(contact.name);
        if (seenNormalized.has(norm)) { totalSkipped++; continue; }
        seenNormalized.add(norm);

        // Skip if phone already exists in DB
        if (contact.phone) {
          const hmac = hmacSearch(contact.phone.replace(/[\s\-\(\)]/g, ''));
          if (existingHmacs.has(hmac)) { totalSkipped++; continue; }
        }

        // Multi-step matching: exact normalized -> nickname_normalized column -> prefix -> phone cross-check
        let existingId = clientMap.get(norm) ?? normMap.get(norm) ?? null;

        // Fallback: prefix match for names like "Mustafa B." -> matches "Mustafa"
        if (!existingId && norm.length >= 4) {
          for (const [key, id] of normMap.entries()) {
            if (key.length >= 4 && (norm.startsWith(key) || key.startsWith(norm))) {
              existingId = id;
              break;
            }
          }
        }

        // Fallback: phone cross-check against client_contacts
        if (!existingId && contact.phone) {
          const hmac = hmacSearch(contact.phone.replace(/[\s\-\(\)]/g, ''));
          const ccMatch = contactPhoneMap.get(hmac);
          if (ccMatch) existingId = ccMatch;
        }

        if (existingId) {
          if (contact.phone) {
            toUpdatePhone.push({ id: existingId, phone: contact.phone });
          } else {
            totalSkipped++;
          }
        } else {
          toCreate.push({ name: contact.name, phone: contact.phone });
        }
      }

      // CREATE new clients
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
              client_number, nickname, nickname_normalized, phone_encrypted, phone_hmac,
              deep_link_token, source, trust_level, trust_score,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'google_contacts', 'new', 100, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            args: [clientNumber, c.name, normalizeNickname(c.name), phoneEncrypted, phoneHmac, deepLinkToken],
          });
          totalCreated++;
        } catch { /* skip duplicates */ }
      }

      // UPDATE phones for existing clients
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
          if (r.rowsAffected > 0) totalUpdated++;
        } catch { /* skip */ }
      }

      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);

    console.log(`[cron/contacts-sync] Done: ${pageCount} pages, ${totalContacts} contacts, ${totalCreated} created, ${totalUpdated} updated, ${totalSkipped} skipped`);

    return NextResponse.json({
      success: true,
      pageCount,
      totalContacts,
      created: totalCreated,
      updated: totalUpdated,
      skipped: totalSkipped,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[cron/contacts-sync] Unexpected error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
