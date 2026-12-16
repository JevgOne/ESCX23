import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSharedAccessToken, fetchGoogleContacts } from '@/lib/gcal';
import { requireBooking } from '@/lib/auth';

// Allow up to 60s for large contact lists (7000+ contacts)
export const maxDuration = 60;

/**
 * POST /api/contacts/sync
 * Sync Google Contacts → booking_clients table.
 * Creates new clients for contacts not yet in the system.
 * Updates phone/email for existing clients (matched by nickname = contact name).
 */
export async function POST() {
  await requireBooking();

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

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const contact of contacts) {
    if (!contact.name) { skipped++; continue; }

    // Check if client already exists (by nickname or client_number)
    const existing = await db.execute({
      sql: `SELECT id, phone_hash, nickname FROM booking_clients WHERE nickname = ? OR client_number = ? LIMIT 1`,
      args: [contact.name, contact.name],
    });

    if (existing.rows.length > 0) {
      // Client exists — update phone/email if missing
      const clientId = Number(existing.rows[0].id);
      if (contact.phone) {
        await db.execute({
          sql: `UPDATE booking_clients SET phone = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND (phone IS NULL OR phone = '')`,
          args: [contact.phone, clientId],
        });
      }
      updated++;
    } else {
      // Create new client from contact
      const clientNum = contact.name; // Use contact name as client_number (e.g. KL22021)
      await db.execute({
        sql: `INSERT INTO booking_clients (client_number, nickname, phone, source, trust_level, created_at)
              VALUES (?, ?, ?, 'google_contacts', 'new', CURRENT_TIMESTAMP)`,
        args: [clientNum, contact.name, contact.phone],
      });
      created++;
    }
  }

  return NextResponse.json({
    success: true,
    total: contacts.length,
    created,
    updated,
    skipped,
  });
}
