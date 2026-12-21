/**
 * STUDIOFLOW — Client Dedup Review Page
 * Admin-only: detect + merge duplicate clients.
 * Server Component renders initial data, DedupActions handles merge interaction.
 */

import { getCurrentUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
import DedupActions from '@/components/booking/DedupActions';

export const dynamic = 'force-dynamic';

export default async function DedupPage() {
  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') redirect('/booking/dashboard');

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />

      <div className="dd-topbar">
        <span className="dd-topbar-title">Deduplikace klientu</span>
        <a href="/booking/clients" className="dd-back">Zpet na klienty</a>
      </div>

      <div className="dd-desc">
        Automaticka detekce duplicitnich klientu. <strong>DEFINITE</strong> = stejny telefon/Telegram (bezpecne).
        <strong> HIGH</strong> = stejne jmeno + stejna divka. <strong>MEDIUM</strong> = podobne jmeno.
      </div>

      <DedupActions />
    </>
  );
}

const STYLES = `
.dd-topbar {
  display: flex; align-items: center; justify-content: space-between;
  margin: calc(-1 * var(--sf-pad)) calc(-1 * var(--sf-pad)) 0;
  padding: 12px var(--sf-pad);
  background: var(--bg-soft);
  border-bottom: 1px solid var(--line);
}
.dd-topbar-title { font-size: 18px; font-weight: 700; }
.dd-back {
  font-size: 12px; color: var(--muted); text-decoration: none;
  padding: 6px 12px; border: 1px solid var(--line); border-radius: 6px;
}
.dd-back:hover { color: var(--coral); border-color: var(--coral); }
.dd-desc {
  padding: 14px var(--sf-pad); margin: 0 calc(-1 * var(--sf-pad));
  border-bottom: 1px solid var(--line);
  font-size: 13px; color: var(--dim); line-height: 1.5;
}
.dd-desc strong { color: var(--muted); }
`;
