'use server';

import { db } from './db';
import { requireGirl, requireBooking } from './auth';

/**
 * Upsert a girl's private note for a client.
 * Only the girl herself can write/edit her own note.
 */
export async function upsertGirlNote(
  clientId: number,
  note: string,
): Promise<{ ok: true } | { error: string }> {
  const user = await requireGirl();
  if (!user.girl_id) return { error: 'Ucet neni propojen s divkou.' };

  if (!note.trim()) {
    // Delete note if empty
    await db.execute({
      sql: 'DELETE FROM client_girl_notes WHERE client_id = ? AND girl_id = ?',
      args: [clientId, user.girl_id],
    });
    return { ok: true };
  }

  await db.execute({
    sql: `INSERT INTO client_girl_notes (client_id, girl_id, note)
          VALUES (?, ?, ?)
          ON CONFLICT(client_id, girl_id) DO UPDATE SET note = ?, updated_at = datetime('now')`,
    args: [clientId, user.girl_id, note.trim(), note.trim()],
  });

  return { ok: true };
}

/**
 * Get a specific girl's note for a client.
 */
export async function getGirlNoteForClient(
  clientId: number,
  girlId: number,
): Promise<string | null> {
  const result = await db.execute({
    sql: 'SELECT note FROM client_girl_notes WHERE client_id = ? AND girl_id = ?',
    args: [clientId, girlId],
  });
  return result.rows[0]?.note ? String(result.rows[0].note) : null;
}

/**
 * Get ALL girl notes for a client (admin/manager/operator only).
 */
export async function getAllGirlNotesForClient(
  clientId: number,
): Promise<{ girlId: number; girlName: string; note: string; updatedAt: string }[]> {
  await requireBooking();

  const result = await db.execute({
    sql: `SELECT cgn.girl_id, g.name AS girl_name, cgn.note, cgn.updated_at
          FROM client_girl_notes cgn
          JOIN girls g ON g.id = cgn.girl_id
          WHERE cgn.client_id = ?
          ORDER BY cgn.updated_at DESC`,
    args: [clientId],
  });

  return result.rows.map(r => ({
    girlId: Number(r.girl_id),
    girlName: String(r.girl_name),
    note: String(r.note),
    updatedAt: String(r.updated_at),
  }));
}
