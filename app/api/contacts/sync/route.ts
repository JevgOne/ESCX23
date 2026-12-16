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

    console.log(`[contacts/sync] Fetched ${contacts.length} contacts, processing...`);

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let errors = 0;

    for (const contact of contacts) {
      if (!contact.name) { skipped++; continue; }

      try {
        // Check if client already exists (by nickname or client_number)
        const existing = await db.execute({
          sql: `SELECT id, nickname FROM booking_clients WHERE nickname = ? OR client_number = ? LIMIT 1`,
          args: [contact.name, contact.name],
        });

        if (existing.rows.length > 0) {
          // Client exists — update phone if missing
          if (contact.phone) {
            const clientId = Number(existing.rows[0].id);
            await db.execute({
              sql: `UPDATE booking_clients SET phone = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ? AND (phone IS NULL OR phone = '')`,
              args: [contact.phone, clientId],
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
          created++;
        }
      } catch (dbErr) {
        errors++;
        if (errors <= 3) {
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
