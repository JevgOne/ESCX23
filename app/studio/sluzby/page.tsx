import { requireGirl } from '@/lib/auth';
import { db } from '@/lib/db';
import { updateGirlServices } from '@/lib/studio-actions';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CATEGORY_LABELS: Record<string, string> = {
  basic: 'Zakladni',
  oral: 'Oralni',
  special: 'Specialni',
  massage: 'Masaze',
  extras: 'Extra',
  types: 'Typ setkani',
};

const CATEGORY_ORDER = ['basic', 'oral', 'special', 'massage', 'extras', 'types'];

interface ServiceRow {
  id: number;
  slug: string;
  name: string;
  category: string;
  active: boolean;
}

const SLUZBY_STYLES = `
  .svc-group { margin-bottom: 24px; }
  .svc-cat {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--coral);
    margin-bottom: 10px;
    padding: 0 4px;
  }
  .svc-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .svc-chip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    border-radius: 10px;
    background: var(--bg-elev);
    border: 1px solid var(--line);
    color: var(--muted);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s;
    user-select: none;
  }
  .svc-chip:hover {
    border-color: var(--coral);
    color: var(--text);
  }
  .svc-chip.active {
    background: rgba(242,125,141,0.15);
    border-color: var(--coral);
    color: var(--coral);
  }
  .svc-chip input[type="checkbox"] {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    accent-color: var(--coral);
    cursor: pointer;
    flex-shrink: 0;
  }
  .svc-save {
    display: block;
    width: 100%;
    max-width: 300px;
    margin: 24px auto 0;
    padding: 14px 24px;
    background: linear-gradient(135deg, var(--coral), #d63384);
    color: #fff;
    font-size: 14px;
    font-weight: 700;
    border: none;
    border-radius: 12px;
    cursor: pointer;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    transition: opacity 0.15s;
  }
  .svc-save:hover { opacity: 0.9; }
  .svc-alert {
    padding: 12px 16px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 16px;
    background: rgba(34,197,94,0.1);
    border: 1px solid rgba(34,197,94,0.3);
    color: #86efac;
  }
  .svc-wrap { padding: 16px 20px; max-width: 720px; }
`;

export default async function StudioSluzbyPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const [allRes, girlRes] = await Promise.all([
    db.execute(`SELECT id, slug, name_cs, category FROM services ORDER BY category, id`),
    db.execute({ sql: `SELECT service_id FROM girl_services WHERE girl_id = ?`, args: [girlId] }),
  ]);

  const activeIds = new Set(girlRes.rows.map((r) => Number(r.service_id)));

  const services: ServiceRow[] = allRes.rows.map((r) => ({
    id: Number(r.id),
    slug: String(r.slug),
    name: String(r.name_cs),
    category: String(r.category),
    active: activeIds.has(Number(r.id)),
  }));

  const grouped = new Map<string, ServiceRow[]>();
  for (const svc of services) {
    if (!grouped.has(svc.category)) grouped.set(svc.category, []);
    grouped.get(svc.category)!.push(svc);
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: SLUZBY_STYLES }} />

      <div className="svc-wrap">
        {sp.saved === '1' && (
          <div className="svc-alert">Sluzby ulozeny!</div>
        )}

        <form action={updateGirlServices} style={{ maxWidth: 720 }}>
          {CATEGORY_ORDER.map((cat) => {
            const items = grouped.get(cat);
            if (!items || items.length === 0) return null;
            return (
              <div key={cat} className="svc-group">
                <h3 className="svc-cat">{CATEGORY_LABELS[cat] ?? cat}</h3>
                <div className="svc-grid">
                  {items.map((svc) => (
                    <label key={svc.id} className={`svc-chip${svc.active ? ' active' : ''}`}>
                      <input
                        type="checkbox"
                        name="services"
                        value={svc.id}
                        defaultChecked={svc.active}
                      />
                      <span>{svc.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}

          <button type="submit" className="svc-save">
            Ulozit sluzby
          </button>
        </form>
      </div>
    </>
  );
}
