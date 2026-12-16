/**
 * STUDIOFLOW — Fuzzy client matching for GCal imports.
 *
 * GCal event summaries often contain girl name + client identifier.
 * After stripping the girl name, we need to match the remaining text
 * to an existing booking_client. This module provides a multi-step
 * fuzzy lookup: exact nickname → exact client_number → LIKE prefix.
 */

import { db } from './db';

/**
 * Find a booking client by nickname with fuzzy fallback.
 *
 * Match order:
 * 1. Exact match on nickname
 * 2. Exact match on client_number (e.g. "LG-42" typed into GCal title)
 * 3. LIKE prefix match — nickname starts with clientName OR clientName starts with nickname
 *
 * Returns client ID or null if no match found.
 */
export async function findClientFuzzy(clientName: string): Promise<number | null> {
  if (!clientName || clientName === 'Google Calendar') return null;

  // 1. Exact nickname match
  const exact = await db.execute({
    sql: 'SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1',
    args: [clientName],
  });
  if (exact.rows.length > 0) return Number(exact.rows[0].id);

  // 2. Exact client_number match
  const byNumber = await db.execute({
    sql: 'SELECT id FROM booking_clients WHERE client_number = ? LIMIT 1',
    args: [clientName],
  });
  if (byNumber.rows.length > 0) return Number(byNumber.rows[0].id);

  // 3. Fuzzy prefix: nickname starts with clientName OR clientName starts with nickname
  //    Only match if the stored nickname is long enough (5+ chars) to avoid
  //    false positives like "Novy" matching "Novy1612" (different clients).
  //    e.g. "Cizinec140301" matches stored "Cizinec" (7 chars, OK)
  //    e.g. "Novy1612" should NOT match stored "Novy" (4 chars, too short)
  const fuzzy = await db.execute({
    sql: `SELECT id FROM booking_clients
          WHERE (nickname LIKE ? || '%' AND LENGTH(?) >= 5)
             OR (? LIKE nickname || '%' AND LENGTH(nickname) >= 5)
          ORDER BY total_visits DESC
          LIMIT 1`,
    args: [clientName, clientName, clientName],
  });
  if (fuzzy.rows.length > 0) return Number(fuzzy.rows[0].id);

  return null;
}
