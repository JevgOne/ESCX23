import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSharedAccessToken, watchCalendar } from '@/lib/gcal';

/**
 * POST /api/gcal/assign — assign a Google Calendar to a girl.
 * Body: { girlId: number, calendarId: string | null }
 * calendarId = null → disconnect
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json() as { girlId: number; calendarId: string | null };
  const { girlId, calendarId } = body;

  if (!girlId) {
    return NextResponse.json({ error: 'girlId is required' }, { status: 400 });
  }

  // Update girl's calendar ID
  await db.execute({
    sql: `UPDATE girls SET gcal_calendar_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    args: [calendarId, girlId],
  });

  // Setup watch for real-time sync if assigning
  if (calendarId) {
    const shared = await getSharedAccessToken();
    if (shared) {
      watchCalendar(shared.token, girlId, calendarId).catch(() => {});
    }
  }

  return NextResponse.json({ success: true });
}
