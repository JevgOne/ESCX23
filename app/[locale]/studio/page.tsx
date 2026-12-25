import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function OldStudioPage() {
  redirect('/studio/dashboard');
}
