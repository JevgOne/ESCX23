import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSharedAccessToken, fetchGoogleContacts } from '@/lib/gcal';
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

    console.log(`[contacts/sync] Fetched ${contacts.length} contacts`);

    // 1) Load all existing clients in ONE query
    const allClients = await db.execute(
      `SELECT id, client_number, nickname FROM booking_clients`
    );
    const clientMap = new Map<string, number>();
    for (const row of allClients.rows) {
      const id = Number(row.id);
      if (row.nickname) clientMap.set(normalize(String(row.nickname)), id);
      if (row.client_number) clientMap.set(normalize(String(row.client_number)), id);
    }

    // 2) Split contacts into "new" (to create) and "existing" (to update)
    const toCreate: Array<{ name: string; phone: string | null }> = [];
    const toUpdatePhone: Array<{ id: number; phone: string }> = [];
    let skipped = 0;
    const seenNormalized = new Set<string>();

    for (const contact of contacts) {
      if (!contact.name) { skipped++; continue; }

      const norm = normalize(contact.name);

      // Skip duplicates within same batch
      if (seenNormalized.has(norm)) { skipped++; continue; }
      seenNormalized.add(norm);

      const existingId = clientMap.get(norm);
      if (existingId) {
        if (contact.phone) {
          toUpdatePhone.push({ id: existingId, phone: contact.phone });
        }
      } else {
        toCreate.push({ name: contact.name, phone: contact.phone });
      }
    }

    console.log(`[contacts/sync] ${toCreate.length} to create, ${toUpdatePhone.length} to update, ${skipped} skipped`);

    // 3) Batch CREATE in chunks of 50 (SQLite has parameter limits)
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
      } catch (e) {
        // Fallback: insert one by one on batch error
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

    // 4) Batch UPDATE phones (only where phone is currently empty)
    let updated = 0;
    for (let i = 0; i < toUpdatePhone.length; i += CHUNK) {
      const chunk = toUpdatePhone.slice(i, i + CHUNK);
      for (const u of chunk) {
        try {
          const r = await db.execute({
            sql: `UPDATE booking_clients SET phone = ?, updated_at = CURRENT_TIMESTAMP
                  WHERE id = ? AND (phone IS NULL OR phone = '')`,
            args: [u.phone, u.id],
          });
          if (r.rowsAffected > 0) updated++;
        } catch { /* skip */ }
      }
    }

    console.log(`[contacts/sync] Done: ${created} created, ${updated} updated, ${skipped} skipped`);

    return NextResponse.json({
      success: true,
      total: contacts.length,
      created,
      updated,
      skipped,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Neznama chyba';
    console.error('[contacts/sync] Unexpected error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
