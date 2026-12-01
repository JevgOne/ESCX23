import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const auth = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const pingUrl = process.env.PARAMOUR_PING_URL;
  if (!pingUrl) {
    return NextResponse.json({ error: 'PARAMOUR_PING_URL not configured' }, { status: 500 });
  }

  try {
    const res = await fetch(pingUrl, { method: 'POST' });
    return NextResponse.json({
      success: true,
      status: res.status,
      message: 'Paramour ping sent',
    });
  } catch (err) {
    console.error('Paramour ping failed:', err);
    return NextResponse.json({ error: 'Ping failed' }, { status: 500 });
  }
}
