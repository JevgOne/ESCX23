/**
 * Trust score system — numeric reputation score for booking clients.
 *
 * Score range: 0–200, default 100 for new clients.
 * Below 40 → client is blocked from booking via bot.
 */

import { db } from './db';
import { logAudit } from './audit';

const TRUST_SCORE_MIN = 0;
const TRUST_SCORE_MAX = 200;
const TRUST_SCORE_BLOCK_THRESHOLD = 40;

export type TrustScoreEvent =
  | 'completed_visit'    // +10
  | 'no_show'            // -30
  | 'no_show_reversal'   // +30 (admin corrects no_show → cancelled_girl)
  | 'unconfirmed_cancel' // -30 (cron auto-cancel)
  | 'cancel_no_reason'   // -15
  | 'cancel_with_reason' // -5
  | 'admin_adjust';      // variable

const EVENT_POINTS: Record<Exclude<TrustScoreEvent, 'admin_adjust'>, number> = {
  completed_visit: 10,
  no_show: -30,
  no_show_reversal: 30,
  unconfirmed_cancel: -30,
  cancel_no_reason: -15,
  cancel_with_reason: -5,
};

export async function updateTrustScore(
  clientId: number,
  event: TrustScoreEvent,
  customDelta?: number,
  bookingId?: number,
): Promise<{ newScore: number; isBlocked: boolean }> {
  const delta = event === 'admin_adjust' ? (customDelta ?? 0) : EVENT_POINTS[event];

  // Atomic update with clamping
  await db.execute({
    sql: `UPDATE booking_clients
          SET trust_score = MAX(?, MIN(?, COALESCE(trust_score, 100) + ?)),
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
    args: [TRUST_SCORE_MIN, TRUST_SCORE_MAX, delta, clientId],
  });

  // Fetch new score
  const result = await db.execute({
    sql: 'SELECT trust_score FROM booking_clients WHERE id = ?',
    args: [clientId],
  });
  const newScore = Number(result.rows[0]?.trust_score ?? 100);
  const isBlocked = newScore < TRUST_SCORE_BLOCK_THRESHOLD;

  // Audit log
  logAudit({
    bookingId,
    action: `trust_score.${event}`,
    actorType: event === 'admin_adjust' ? 'user' : 'system',
    entityType: 'client',
    entityId: clientId,
    details: { event, delta, newScore, isBlocked },
  }).catch(() => {});

  return { newScore, isBlocked };
}

export function isClientBlocked(trustScore: number | null): boolean {
  return (trustScore ?? 100) < TRUST_SCORE_BLOCK_THRESHOLD;
}

export const TRUST_SCORE_BLOCK_THRESHOLD_VALUE = TRUST_SCORE_BLOCK_THRESHOLD;
