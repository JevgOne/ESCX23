/**
 * STUDIOFLOW — Client Dedup API
 *
 * GET  /api/admin/dedup — detect duplicate client groups (3 confidence tiers)
 * POST /api/admin/dedup — merge a specific pair { keepId, mergeId }
 *
 * Safety: NEVER auto-merge on name alone. Phone/TG HMAC = safe. Name = human review.
 */

import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { mergeClients } from '@/lib/client-actions';

interface DedupGroup {
  confidence: 'definite' | 'high' | 'medium';
  reason: string;
  keep: { id: number; clientNumber: string; nickname: string; visits: number; source: string; hasPhone: boolean; hasTelegram: boolean };
  merge: { id: number; clientNumber: string; nickname: string; visits: number; source: string; hasPhone: boolean; hasTelegram: boolean }[];
}

function pickKeep(clients: { id: number; client_number: string; nickname: string; total_visits: number; source: string; has_phone: boolean; has_telegram: boolean }[]) {
  // Priority: has telegram > has phone > LG- prefix > more visits > earliest ID
  const sorted = [...clients].sort((a, b) => {
    if (a.has_telegram !== b.has_telegram) return a.has_telegram ? -1 : 1;
    if (a.has_phone !== b.has_phone) return a.has_phone ? -1 : 1;
    const aIsLG = a.client_number.startsWith('LG-');
    const bIsLG = b.client_number.startsWith('LG-');
    if (aIsLG !== bIsLG) return aIsLG ? -1 : 1;
    if (a.total_visits !== b.total_visits) return b.total_visits - a.total_visits;
    return a.id - b.id;
  });
  return sorted[0];
}

function mapClient(r: { id: number; client_number: string; nickname: string; total_visits: number; source: string; has_phone: boolean; has_telegram: boolean }) {
  return {
    id: r.id,
    clientNumber: r.client_number,
    nickname: r.nickname,
    visits: r.total_visits,
    source: r.source,
    hasPhone: r.has_phone,
    hasTelegram: r.has_telegram,
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const groups: DedupGroup[] = [];
  const seen = new Set<number>();

  // Load all clients with their contact info for matching
  const allClients = await db.execute(`
    SELECT bc.id, bc.client_number, bc.nickname, bc.nickname_normalized,
           bc.total_visits, bc.source, bc.is_banned,
           (bc.phone_hmac IS NOT NULL OR EXISTS (
             SELECT 1 FROM client_contacts cc WHERE cc.client_id = bc.id AND cc.channel IN ('phone', 'whatsapp') AND cc.value_hmac IS NOT NULL
           )) AS has_phone,
           (bc.telegram_id IS NOT NULL OR bc.telegram_id_hmac IS NOT NULL OR EXISTS (
             SELECT 1 FROM telegram_users tu WHERE tu.client_id = bc.id
           )) AS has_telegram
    FROM booking_clients bc
    ORDER BY bc.id
  `);

  const clientMap = new Map<number, {
    id: number; client_number: string; nickname: string; nickname_normalized: string | null;
    total_visits: number; source: string; has_phone: boolean; has_telegram: boolean;
  }>();
  for (const r of allClients.rows) {
    clientMap.set(Number(r.id), {
      id: Number(r.id),
      client_number: String(r.client_number),
      nickname: String(r.nickname),
      nickname_normalized: r.nickname_normalized ? String(r.nickname_normalized) : null,
      total_visits: Number(r.total_visits),
      source: String(r.source),
      has_phone: Number(r.has_phone) === 1,
      has_telegram: Number(r.has_telegram) === 1,
    });
  }

  // ─── Phase 1: DEFINITE — same phone HMAC ─────────────────────
  const phoneGroups = await db.execute(`
    SELECT cc.value_hmac, GROUP_CONCAT(DISTINCT cc.client_id) AS client_ids
    FROM client_contacts cc
    WHERE cc.channel IN ('phone', 'whatsapp') AND cc.value_hmac IS NOT NULL
    GROUP BY cc.value_hmac
    HAVING COUNT(DISTINCT cc.client_id) > 1
  `);

  for (const r of phoneGroups.rows) {
    const ids = String(r.client_ids).split(',').map(Number).filter(id => clientMap.has(id));
    if (ids.length < 2) continue;

    const clients = ids.map(id => clientMap.get(id)!);
    const keep = pickKeep(clients);
    const mergeList = clients.filter(c => c.id !== keep.id);

    if (!seen.has(keep.id)) {
      groups.push({
        confidence: 'definite',
        reason: 'Stejne telefonni cislo',
        keep: mapClient(keep),
        merge: mergeList.map(mapClient),
      });
      ids.forEach(id => seen.add(id));
    }
  }

  // Also check booking_clients.phone_hmac directly
  const phoneHmacGroups = await db.execute(`
    SELECT bc.phone_hmac, GROUP_CONCAT(bc.id) AS client_ids
    FROM booking_clients bc
    WHERE bc.phone_hmac IS NOT NULL
    GROUP BY bc.phone_hmac
    HAVING COUNT(*) > 1
  `);

  for (const r of phoneHmacGroups.rows) {
    const ids = String(r.client_ids).split(',').map(Number).filter(id => clientMap.has(id) && !seen.has(id));
    if (ids.length < 2) continue;

    const clients = ids.map(id => clientMap.get(id)!);
    const keep = pickKeep(clients);
    const mergeList = clients.filter(c => c.id !== keep.id);

    groups.push({
      confidence: 'definite',
      reason: 'Stejne telefonni cislo (legacy)',
      keep: mapClient(keep),
      merge: mergeList.map(mapClient),
    });
    ids.forEach(id => seen.add(id));
  }

  // ─── Phase 1b: DEFINITE — same telegram_id_hmac ──────────────
  const tgGroups = await db.execute(`
    SELECT bc.telegram_id_hmac, GROUP_CONCAT(bc.id) AS client_ids
    FROM booking_clients bc
    WHERE bc.telegram_id_hmac IS NOT NULL
    GROUP BY bc.telegram_id_hmac
    HAVING COUNT(*) > 1
  `);

  for (const r of tgGroups.rows) {
    const ids = String(r.client_ids).split(',').map(Number).filter(id => clientMap.has(id) && !seen.has(id));
    if (ids.length < 2) continue;

    const clients = ids.map(id => clientMap.get(id)!);
    const keep = pickKeep(clients);
    const mergeList = clients.filter(c => c.id !== keep.id);

    groups.push({
      confidence: 'definite',
      reason: 'Stejny Telegram',
      keep: mapClient(keep),
      merge: mergeList.map(mapClient),
    });
    ids.forEach(id => seen.add(id));
  }

  // ─── Phase 2: HIGH — GCAL-/ICS-/KLIENT with same normalized nickname as LG- ──
  const gcalClients = [...clientMap.values()].filter(c =>
    !seen.has(c.id) &&
    (c.client_number.startsWith('GCAL-') || c.client_number.startsWith('ICS-') || c.client_number.startsWith('KLIENT'))
    && c.nickname_normalized
  );

  // Build normalized → LG- client index
  const lgByNorm = new Map<string, typeof gcalClients>();
  for (const c of clientMap.values()) {
    if (seen.has(c.id)) continue;
    if (!c.client_number.startsWith('LG-')) continue;
    if (!c.nickname_normalized) continue;
    const arr = lgByNorm.get(c.nickname_normalized) ?? [];
    arr.push(c);
    lgByNorm.set(c.nickname_normalized, arr);
  }

  for (const gc of gcalClients) {
    if (seen.has(gc.id)) continue;
    const matches = lgByNorm.get(gc.nickname_normalized!) ?? [];
    if (matches.length !== 1) continue; // Only match if exactly 1 LG- client

    const lgClient = matches[0];
    if (seen.has(lgClient.id)) continue;

    // Verify they share a girl (from bookings)
    const sharedGirl = await db.execute({
      sql: `SELECT 1 FROM bookings_v2 b1
            JOIN bookings_v2 b2 ON b1.girl_id = b2.girl_id
            WHERE b1.client_id = ? AND b2.client_id = ?
            LIMIT 1`,
      args: [gc.id, lgClient.id],
    });

    if (sharedGirl.rows.length > 0) {
      const keep = pickKeep([gc, lgClient]);
      const mergeList = [gc, lgClient].filter(c => c.id !== keep.id);
      groups.push({
        confidence: 'high',
        reason: 'Stejne jmeno + stejna divka',
        keep: mapClient(keep),
        merge: mergeList.map(mapClient),
      });
      seen.add(gc.id);
      seen.add(lgClient.id);
    }
  }

  // ─── Phase 3: MEDIUM — GCAL- clients with similar normalized nickname ─────
  for (const gc of gcalClients) {
    if (seen.has(gc.id)) continue;
    if (!gc.nickname_normalized || gc.nickname_normalized.length < 4) continue;

    // Find LG- clients with similar normalized nickname (prefix match)
    const prefix = gc.nickname_normalized.substring(0, Math.max(4, Math.floor(gc.nickname_normalized.length * 0.7)));
    const similar = await db.execute({
      sql: `SELECT bc.id, bc.client_number, bc.nickname, bc.nickname_normalized,
                   bc.total_visits, bc.source,
                   (bc.phone_hmac IS NOT NULL) AS has_phone,
                   (bc.telegram_id IS NOT NULL OR bc.telegram_id_hmac IS NOT NULL) AS has_telegram
            FROM booking_clients bc
            WHERE bc.client_number LIKE 'LG-%'
              AND bc.nickname_normalized LIKE ? || '%'
              AND bc.id != ?
            LIMIT 3`,
      args: [prefix, gc.id],
    });

    if (similar.rows.length === 1) {
      const lgRow = similar.rows[0];
      const lgClient = {
        id: Number(lgRow.id),
        client_number: String(lgRow.client_number),
        nickname: String(lgRow.nickname),
        nickname_normalized: lgRow.nickname_normalized ? String(lgRow.nickname_normalized) : null,
        total_visits: Number(lgRow.total_visits),
        source: String(lgRow.source),
        has_phone: Number(lgRow.has_phone) === 1,
        has_telegram: Number(lgRow.has_telegram) === 1,
      };

      if (seen.has(lgClient.id)) continue;

      const keep = pickKeep([gc, lgClient]);
      const mergeList = [gc, lgClient].filter(c => c.id !== keep.id);
      groups.push({
        confidence: 'medium',
        reason: 'Podobne jmeno (prefix)',
        keep: mapClient(keep),
        merge: mergeList.map(mapClient),
      });
      seen.add(gc.id);
      seen.add(lgClient.id);
    }
  }

  const summary = {
    total: groups.length,
    definite: groups.filter(g => g.confidence === 'definite').length,
    high: groups.filter(g => g.confidence === 'high').length,
    medium: groups.filter(g => g.confidence === 'medium').length,
  };

  return NextResponse.json({ success: true, summary, groups });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json();
  const { keepId, mergeId } = body;

  if (!keepId || !mergeId || keepId === mergeId) {
    return NextResponse.json({ error: 'Neplatne ID' }, { status: 400 });
  }

  const result = await mergeClients(Number(keepId), Number(mergeId));
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}
