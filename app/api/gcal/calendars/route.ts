import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getSharedAccessToken, listCalendars } from '@/lib/gcal';

/**
 * GET /api/gcal/calendars — list all calendars from the connected Google account.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const shared = await getSharedAccessToken();
  if (!shared) {
    return NextResponse.json({ error: 'No Google account connected', calendars: [] }, { status: 200 });
  }

  try {
    const calendars = await listCalendars(shared.token);
    return NextResponse.json({ calendars });
  } catch (e) {
    return NextResponse.json({ error: String(e), calendars: [] }, { status: 200 });
  }
}
