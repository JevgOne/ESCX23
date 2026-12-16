import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSharedAccessToken, fetchGoogleContacts } from '@/lib/gcal';
import { requireBooking } from '@/lib/auth';

// Allow up to 60s for large contact lists
export const maxDuration = 60;

/**
 * Normalize a name for fuzzy matching:
 * - lowercase
 * - remove diacritics (ěščřžýáíé → escrzya ie)
 * - replace O/o with 0 in codes (KlientO23 → klient023)
 * - strip extra whitespace
 */
function normalize(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // remove diacritics
    .replace(/o/g, '0')   // O → 0 (common confusion in client codes)
    .replace(/\s+/g, '')  // remove all whitespace
    .trim();
}

/**
 * POST /api/contacts/sync
 * Sync Google Contacts → booking_clients table.
 * Fuzzy matching: normalizes names (case, diacritics, O/0 confusion).
 */
export async function POST() {
  await requireBooking();

  try {
    const shared = await getSharedAccessToken();
    if (!shared) {
      return NextResponse.json({ error: 'Google ucet neni propojen' }, { status: 400 });
    }

    let contacts;
    try {
      contacts = await fetchGoogleContacts(shared.token);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Neznama chyba pri nacitani kontaktu';
      console.error('[contacts/sync] fetchGoogleContacts error:', message);
      return NextResponse.json({ error: message }, { status: 502 });
    }

    console.log(`[contacts/sync] Fetched ${contacts.length} contacts, loading existing clients...`);

    // Pre-load all existing clients for fast fuzzy matching (1 query instead of N)
    const allClients = await db.execute(
      `SELECT id, client_number, nickname FROM booking_clients`
    );

    // Build normalized lookup: normalized name → client ID
    const clientMap = new Map<string, number>();
    for (const row of allClients.rows) {
      const id = Number(row.id);
      if (row.nickname) clientMap.set(normalize(String(row.nickname)), id);
      if (row.client_number) clientMap.set(normalize(String(row.client_number)), id);
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let errors = 0;

    for (const contact of contacts) {
      if (!contact.name) { skipped++; continue; }

      const normalizedName = normalize(contact.name);
      const existingId = clientMap.get(normalizedName);

      try {
        if (existingId) {
          // Client exists — update phone if missing
          if (contact.phone) {
            await db.execute({
              sql: `UPDATE booking_clients SET phone = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ? AND (phone IS NULL OR phone = '')`,
              args: [contact.phone, existingId],
            });
          }
          updated++;
        } else {
          // Create new client from contact
          await db.execute({
            sql: `INSERT INTO booking_clients (client_number, nickname, phone, source, trust_level, trust_score, created_at)
                  VALUES (?, ?, ?, 'google_contacts', 'new', 100, CURRENT_TIMESTAMP)`,
            args: [contact.name, contact.name, contact.phone],
          });
          // Add to map so duplicates in the same batch don't create double entries
          clientMap.set(normalizedName, -1);
          created++;
        }
      } catch (dbErr) {
        errors++;
        if (errors <= 5) {
          console.error(`[contacts/sync] DB error for "${contact.name}":`, dbErr);
        }
      }
    }

    console.log(`[contacts/sync] Done: ${created} created, ${updated} updated, ${skipped} skipped, ${errors} errors`);

    return NextResponse.json({
      success: true,
      total: contacts.length,
      created,
      updated,
      skipped,
      errors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Neznama chyba';
    console.error('[contacts/sync] Unexpected error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
