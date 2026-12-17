/**
 * STUDIOFLOW — Fuzzy client matching for GCal imports.
 *
 * GCal event summaries often contain girl name + client identifier.
 * After stripping the girl name, we need to match the remaining text
 * to an existing booking_client. This module provides a multi-step
 * fuzzy lookup: exact → case-insensitive → normalized → prefix.
 */

import { db } from './db';

/**
 * Normalize a nickname for dedup matching:
 * lowercase, strip diacritics, collapse whitespace.
 */
export function normalizeNickname(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

/**
 * Find a booking client by nickname with fuzzy fallback.
 *
 * Match order:
 * 1. Exact match on nickname
 * 2. Exact match on client_number
 * 3. Case-insensitive exact match
 * 4. Normalized nickname match (strip diacritics + lowercase + no spaces)
 * 5. LIKE prefix match (5+ chars guard)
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

  // 3. Case-insensitive exact match
  const ciMatch = await db.execute({
    sql: 'SELECT id FROM booking_clients WHERE LOWER(nickname) = LOWER(?) LIMIT 1',
    args: [clientName],
  });
  if (ciMatch.rows.length > 0) return Number(ciMatch.rows[0].id);

  // 4. Normalized match (uses nickname_normalized column)
  const normalized = normalizeNickname(clientName);
  if (normalized.length >= 3) {
    const normMatch = await db.execute({
      sql: `SELECT id FROM booking_clients
            WHERE nickname_normalized = ?
            ORDER BY total_visits DESC
            LIMIT 1`,
      args: [normalized],
    });
    if (normMatch.rows.length > 0) return Number(normMatch.rows[0].id);
  }

  // 5. Fuzzy prefix: nickname starts with clientName OR clientName starts with nickname
  //    Only match if the stored nickname is long enough (5+ chars) to avoid
  //    false positives like "Novy" matching "Novy1612" (different clients).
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
