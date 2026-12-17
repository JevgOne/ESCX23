'use client';

import { useState, useEffect, useTransition } from 'react';

interface DedupClient {
  id: number;
  clientNumber: string;
  nickname: string;
  visits: number;
  source: string;
  hasPhone: boolean;
  hasTelegram: boolean;
}

interface DedupGroup {
  confidence: 'definite' | 'high' | 'medium';
  reason: string;
  keep: DedupClient;
  merge: DedupClient[];
}

interface DedupResult {
  success: boolean;
  summary: { total: number; definite: number; high: number; medium: number };
  groups: DedupGroup[];
}

const CONF_COLORS: Record<string, { color: string; bg: string }> = {
  definite: { color: '#4ade80', bg: 'rgba(74,222,128,0.12)' },
  high: { color: '#fbbf24', bg: 'rgba(251,191,36,0.12)' },
  medium: { color: '#60a5fa', bg: 'rgba(96,165,250,0.12)' },
};

const STYLES = `
.dd-loading { padding: 40px 20px; text-align: center; color: var(--dim); font-size: 14px; }
.dd-summary {
  display: flex; gap: 12px; padding: 16px 20px; margin: 0 -24px;
  border-bottom: 1px solid var(--line); flex-wrap: wrap;
}
.dd-sum-card {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 14px; border-radius: 10px;
  background: var(--bg-elev); border: 1px solid var(--line);
  font-size: 12px;
}
.dd-sum-num { font-size: 18px; font-weight: 800; }
.dd-sum-label { color: var(--dim); font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; }

.dd-filter-row {
  display: flex; gap: 6px; padding: 12px 20px; margin: 0 -24px;
  border-bottom: 1px solid var(--line); flex-wrap: wrap; align-items: center;
}
.dd-filter-chip {
  padding: 6px 12px; border-radius: 20px;
  background: var(--bg-elev); border: 1px solid var(--line);
  color: var(--muted); font-size: 11px; font-weight: 600;
  cursor: pointer; font-family: inherit;
}
.dd-filter-chip:hover { border-color: var(--coral); color: var(--coral); }
.dd-filter-chip.active { border-color: var(--coral); color: var(--coral); }
.dd-bulk-btn {
  margin-left: auto;
  padding: 6px 14px; border-radius: 8px;
  background: rgba(74,222,128,0.1); border: 1px solid rgba(74,222,128,0.3);
  color: #4ade80; font-size: 11px; font-weight: 700;
  cursor: pointer; font-family: inherit;
}
.dd-bulk-btn:hover { background: rgba(74,222,128,0.2); }
.dd-bulk-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.dd-groups { margin: 0 -24px; }
.dd-group {
  padding: 14px 20px;
  border-bottom: 1px solid var(--line);
  display: flex; align-items: center; gap: 14px;
}
.dd-group.merged { opacity: 0.4; }
.dd-conf {
  padding: 3px 8px; border-radius: 4px;
  font-size: 9px; font-weight: 800; text-transform: uppercase;
  letter-spacing: 0.05em; flex-shrink: 0;
}
.dd-keep, .dd-merge-item {
  display: flex; flex-direction: column; gap: 2px; min-width: 0;
}
.dd-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dd-code { font-size: 10px; color: var(--dim); font-family: ui-monospace, monospace; }
.dd-tags { display: flex; gap: 3px; margin-top: 2px; }
.dd-tag {
  display: inline-block; padding: 1px 5px; border-radius: 3px;
  font-size: 8px; font-weight: 700; text-transform: uppercase;
}
.dd-arrow {
  color: var(--dim); font-size: 16px; flex-shrink: 0;
  display: flex; align-items: center;
}
.dd-reason { font-size: 10px; color: var(--dim); flex-shrink: 0; }
.dd-actions { margin-left: auto; display: flex; gap: 6px; flex-shrink: 0; }
.dd-merge-btn {
  padding: 5px 12px; border-radius: 6px;
  background: rgba(74,222,128,0.1); border: 1px solid rgba(74,222,128,0.3);
  color: #4ade80; font-size: 11px; font-weight: 600;
  cursor: pointer; font-family: inherit;
}
.dd-merge-btn:hover { background: rgba(74,222,128,0.2); }
.dd-merge-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dd-skip-btn {
  padding: 5px 10px; border-radius: 6px;
  background: transparent; border: 1px solid var(--line);
  color: var(--dim); font-size: 11px; font-weight: 600;
  cursor: pointer; font-family: inherit;
}
.dd-skip-btn:hover { color: var(--muted); border-color: var(--muted); }
.dd-empty { padding: 40px 20px; text-align: center; color: var(--dim); font-size: 14px; }
.dd-error { padding: 20px; color: #ef4444; font-size: 13px; text-align: center; }
.dd-merged-label {
  font-size: 10px; color: #4ade80; font-weight: 700;
  padding: 2px 8px; border-radius: 4px;
  background: rgba(74,222,128,0.1);
}

@media (max-width: 768px) {
  .dd-group { flex-wrap: wrap; gap: 8px; }
  .dd-actions { width: 100%; justify-content: flex-end; }
}
`;

export default function DedupActions() {
  const [data, setData] = useState<DedupResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'definite' | 'high' | 'medium'>('all');
  const [merged, setMerged] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    fetch('/api/admin/dedup')
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false); })
      .catch(e => { setError(String(e)); setLoading(false); });
  }, []);

  function groupKey(g: DedupGroup) {
    return `${g.keep.id}-${g.merge.map(m => m.id).join(',')}`;
  }

  function handleMerge(keepId: number, mergeId: number, key: string) {
    startTransition(async () => {
      const res = await fetch('/api/admin/dedup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keepId, mergeId }),
      });
      const result = await res.json();
      if (result.success) {
        setMerged(prev => new Set(prev).add(key));
      } else {
        setError(result.error || 'Chyba pri slucovani');
      }
    });
  }

  function handleBulkMergeDefinite() {
    if (!data) return;
    const definiteGroups = data.groups.filter(g =>
      g.confidence === 'definite' && !merged.has(groupKey(g)) && !skipped.has(groupKey(g))
    );
    if (definiteGroups.length === 0) return;
    if (!confirm(`Sloucit ${definiteGroups.length} DEFINITE skupin? Tato akce je nevratna.`)) return;

    startTransition(async () => {
      for (const g of definiteGroups) {
        for (const m of g.merge) {
          const res = await fetch('/api/admin/dedup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keepId: g.keep.id, mergeId: m.id }),
          });
          const result = await res.json();
          if (result.success) {
            setMerged(prev => new Set(prev).add(groupKey(g)));
          }
        }
      }
    });
  }

  if (loading) return <><style dangerouslySetInnerHTML={{ __html: STYLES }} /><div className="dd-loading">Nacitam duplicity...</div></>;
  if (error) return <><style dangerouslySetInnerHTML={{ __html: STYLES }} /><div className="dd-error">{error}</div></>;
  if (!data || !data.groups) return <><style dangerouslySetInnerHTML={{ __html: STYLES }} /><div className="dd-empty">Zadne duplicity nenalezeny.</div></>;

  const filtered = data.groups.filter(g => {
    if (skipped.has(groupKey(g))) return false;
    if (filter !== 'all' && g.confidence !== filter) return false;
    return true;
  });

  const unmergedDefinite = data.groups.filter(g =>
    g.confidence === 'definite' && !merged.has(groupKey(g)) && !skipped.has(groupKey(g))
  ).length;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />

      <div className="dd-summary">
        <div className="dd-sum-card">
          <div>
            <div className="dd-sum-num">{data.summary.total}</div>
            <div className="dd-sum-label">Celkem</div>
          </div>
        </div>
        <div className="dd-sum-card">
          <div>
            <div className="dd-sum-num" style={{ color: '#4ade80' }}>{data.summary.definite}</div>
            <div className="dd-sum-label">Definite</div>
          </div>
        </div>
        <div className="dd-sum-card">
          <div>
            <div className="dd-sum-num" style={{ color: '#fbbf24' }}>{data.summary.high}</div>
            <div className="dd-sum-label">High</div>
          </div>
        </div>
        <div className="dd-sum-card">
          <div>
            <div className="dd-sum-num" style={{ color: '#60a5fa' }}>{data.summary.medium}</div>
            <div className="dd-sum-label">Medium</div>
          </div>
        </div>
      </div>

      <div className="dd-filter-row">
        {(['all', 'definite', 'high', 'medium'] as const).map(f => (
          <button
            key={f}
            className={`dd-filter-chip${filter === f ? ' active' : ''}`}
            onClick={() => setFilter(f)}
          >
            {f === 'all' ? 'Vsechny' : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
        {unmergedDefinite > 0 && (
          <button
            className="dd-bulk-btn"
            onClick={handleBulkMergeDefinite}
            disabled={isPending}
          >
            Sloucit vsechny Definite ({unmergedDefinite})
          </button>
        )}
      </div>

      <div className="dd-groups">
        {filtered.length === 0 && (
          <div className="dd-empty">Zadne duplicity v teto kategorii.</div>
        )}
        {filtered.map((g) => {
          const key = groupKey(g);
          const isMerged = merged.has(key);
          const conf = CONF_COLORS[g.confidence];

          return (
            <div key={key} className={`dd-group${isMerged ? ' merged' : ''}`}>
              <span className="dd-conf" style={{ color: conf.color, background: conf.bg }}>
                {g.confidence}
              </span>

              <div className="dd-keep">
                <span className="dd-name" style={{ color: '#4ade80' }}>{g.keep.nickname}</span>
                <span className="dd-code">{g.keep.clientNumber}</span>
                <div className="dd-tags">
                  <span className="dd-tag" style={{ background: 'rgba(242,125,141,0.12)', color: 'var(--coral)' }}>{g.keep.visits}x</span>
                  {g.keep.hasPhone && <span className="dd-tag" style={{ background: 'rgba(74,222,128,0.12)', color: '#4ade80' }}>TEL</span>}
                  {g.keep.hasTelegram && <span className="dd-tag" style={{ background: 'rgba(34,158,217,0.12)', color: '#229ED9' }}>TG</span>}
                </div>
              </div>

              <div className="dd-arrow">&larr;</div>

              {g.merge.map(m => (
                <div key={m.id} className="dd-merge-item">
                  <span className="dd-name">{m.nickname}</span>
                  <span className="dd-code">{m.clientNumber}</span>
                  <div className="dd-tags">
                    <span className="dd-tag" style={{ background: 'rgba(242,125,141,0.12)', color: 'var(--coral)' }}>{m.visits}x</span>
                    {m.hasPhone && <span className="dd-tag" style={{ background: 'rgba(74,222,128,0.12)', color: '#4ade80' }}>TEL</span>}
                    {m.hasTelegram && <span className="dd-tag" style={{ background: 'rgba(34,158,217,0.12)', color: '#229ED9' }}>TG</span>}
                  </div>
                </div>
              ))}

              <span className="dd-reason">{g.reason}</span>

              <div className="dd-actions">
                {isMerged ? (
                  <span className="dd-merged-label">Slouceno</span>
                ) : (
                  <>
                    {g.merge.map(m => (
                      <button
                        key={m.id}
                        className="dd-merge-btn"
                        onClick={() => handleMerge(g.keep.id, m.id, key)}
                        disabled={isPending}
                      >
                        Sloucit
                      </button>
                    ))}
                    <button
                      className="dd-skip-btn"
                      onClick={() => setSkipped(prev => new Set(prev).add(key))}
                    >
                      Preskocit
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
