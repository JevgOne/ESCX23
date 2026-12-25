import { requireGirl } from '@/lib/auth';
import { db } from '@/lib/db';
import { uploadStory, deleteStory } from '@/lib/studio-actions';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface StoryRow {
  id: number;
  mediaUrl: string;
  mediaType: string;
  isActive: boolean;
  viewsCount: number;
  createdAt: string;
  expiresAt: string | null;
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));
  if (hours < 1) return 'pred chvili';
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

function timeLeft(dateStr: string): string {
  const diff = new Date(dateStr).getTime() - Date.now();
  if (diff <= 0) return 'expirovano';
  const hours = Math.floor(diff / (1000 * 60 * 60));
  if (hours < 1) {
    const mins = Math.floor(diff / (1000 * 60));
    return `${mins}min`;
  }
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

const STORIES_STYLES = `
  .stories-wrap { padding: 16px 20px; }
  .stories-title {
    font-size: 18px;
    font-weight: 800;
    margin-bottom: 16px;
    color: var(--text);
  }
  .stories-upload {
    padding: 20px;
    border-radius: 14px;
    background: var(--bg-elev);
    border: 1px dashed var(--line);
    margin-bottom: 24px;
  }
  .stories-upload-label {
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
    margin-bottom: 12px;
    display: block;
  }
  .stories-file-input {
    display: block;
    width: 100%;
    padding: 10px;
    border-radius: 10px;
    background: var(--bg-soft);
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 13px;
    margin-bottom: 12px;
  }
  .stories-file-input::file-selector-button {
    background: var(--bg-elev);
    border: 1px solid var(--line);
    color: var(--text);
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    margin-right: 10px;
  }
  .stories-hint {
    font-size: 11px;
    color: var(--dim);
    margin-bottom: 12px;
  }
  .stories-submit {
    display: block;
    width: 100%;
    padding: 12px 20px;
    background: linear-gradient(135deg, var(--coral), #d63384);
    color: #fff;
    font-size: 13px;
    font-weight: 700;
    border: none;
    border-radius: 10px;
    cursor: pointer;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    transition: opacity 0.15s;
  }
  .stories-submit:hover { opacity: 0.9; }
  .stories-section-title {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--dim);
    margin-bottom: 12px;
    padding-top: 8px;
  }
  .stories-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 12px;
    margin-bottom: 24px;
  }
  .story-card {
    border-radius: 12px;
    background: var(--bg-elev);
    border: 1px solid var(--line);
    overflow: hidden;
    position: relative;
  }
  .story-card.expired { opacity: 0.5; }
  .story-thumb {
    width: 100%;
    aspect-ratio: 9/16;
    object-fit: cover;
    display: block;
    background: var(--bg);
  }
  .story-video-thumb {
    width: 100%;
    aspect-ratio: 9/16;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    color: var(--dim);
  }
  .story-info {
    padding: 8px 10px;
  }
  .story-meta {
    font-size: 11px;
    color: var(--dim);
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
  }
  .story-views {
    font-size: 11px;
    color: var(--muted);
  }
  .story-status {
    display: inline-block;
    font-size: 10px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 4px;
    text-transform: uppercase;
  }
  .story-status.active {
    background: rgba(74,222,128,0.15);
    color: var(--green);
  }
  .story-status.expired {
    background: rgba(239,68,68,0.15);
    color: var(--red);
  }
  .story-delete {
    display: block;
    width: 100%;
    padding: 6px;
    background: transparent;
    border: none;
    border-top: 1px solid var(--line);
    color: var(--red);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s;
  }
  .story-delete:hover { background: rgba(239,68,68,0.1); }
  .stories-empty {
    text-align: center;
    padding: 32px 16px;
    color: var(--dim);
    font-size: 13px;
  }
  .stories-alert {
    padding: 12px 16px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 16px;
  }
  .stories-alert.success {
    background: rgba(34,197,94,0.1);
    border: 1px solid rgba(34,197,94,0.3);
    color: #86efac;
  }
  .stories-alert.error {
    background: rgba(239,68,68,0.1);
    border: 1px solid rgba(239,68,68,0.3);
    color: #fca5a5;
  }
`;

const ERROR_MESSAGES: Record<string, string> = {
  nofile: 'Nebyl vybrany zadny soubor.',
  toolarge: 'Soubor je prilis velky (max 50 MB).',
  badtype: 'Nepodporovany format. Povolene: JPG, PNG, WebP, MP4, MOV, WebM.',
};

export default async function StudioStoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; deleted?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireGirl();
  const girlId = user.girl_id!;

  const res = await db.execute({
    sql: `SELECT id, media_url, media_type, is_active, views_count, created_at, expires_at
          FROM stories WHERE girl_id = ? ORDER BY created_at DESC LIMIT 20`,
    args: [girlId],
  });

  const stories: StoryRow[] = res.rows.map((r) => ({
    id: Number(r.id),
    mediaUrl: String(r.media_url),
    mediaType: String(r.media_type ?? 'image'),
    isActive: Number(r.is_active) === 1 && (!r.expires_at || new Date(String(r.expires_at)) > new Date()),
    viewsCount: Number(r.views_count ?? 0),
    createdAt: String(r.created_at),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
  }));

  const active = stories.filter((s) => s.isActive);
  const expired = stories.filter((s) => !s.isActive);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STORIES_STYLES }} />

      <div className="stories-wrap">
        <h1 className="stories-title">Moje Stories</h1>

        {sp.saved === '1' && (
          <div className="stories-alert success">Story nahrano!</div>
        )}
        {sp.deleted === '1' && (
          <div className="stories-alert success">Story smazano.</div>
        )}
        {sp.error && (
          <div className="stories-alert error">
            {ERROR_MESSAGES[sp.error] ?? 'Nastala chyba.'}
          </div>
        )}

        <div className="stories-upload">
          <form action={uploadStory} encType="multipart/form-data">
            <label className="stories-upload-label">Pridat story</label>
            <input type="file" name="media" accept="image/*,video/*" className="stories-file-input" required />
            <div className="stories-hint">Foto nebo video, max 50 MB. Vyprsi za 7 dni.</div>
            <button type="submit" className="stories-submit">Nahrat</button>
          </form>
        </div>

        {active.length > 0 && (
          <>
            <div className="stories-section-title">
              Aktivni ({active.length})
            </div>
            <div className="stories-grid">
              {active.map((s) => (
                <div key={s.id} className="story-card">
                  {s.mediaType === 'video' ? (
                    <div className="story-video-thumb">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="5,3 19,12 5,21" />
                      </svg>
                    </div>
                  ) : (
                    <img src={s.mediaUrl} alt="" className="story-thumb" loading="lazy" />
                  )}
                  <div className="story-info">
                    <div className="story-meta">
                      <span>{timeAgo(s.createdAt)}</span>
                      {s.expiresAt && <span>{timeLeft(s.expiresAt)}</span>}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="story-status active">aktivni</span>
                      <span className="story-views">{s.viewsCount}x</span>
                    </div>
                  </div>
                  <form action={deleteStory}>
                    <input type="hidden" name="storyId" value={s.id} />
                    <button type="submit" className="story-delete">Smazat</button>
                  </form>
                </div>
              ))}
            </div>
          </>
        )}

        {expired.length > 0 && (
          <>
            <div className="stories-section-title">
              Expirovane ({expired.length})
            </div>
            <div className="stories-grid">
              {expired.map((s) => (
                <div key={s.id} className="story-card expired">
                  {s.mediaType === 'video' ? (
                    <div className="story-video-thumb">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="5,3 19,12 5,21" />
                      </svg>
                    </div>
                  ) : (
                    <img src={s.mediaUrl} alt="" className="story-thumb" loading="lazy" />
                  )}
                  <div className="story-info">
                    <div className="story-meta">
                      <span>{timeAgo(s.createdAt)}</span>
                    </div>
                    <span className="story-status expired">expirovano</span>
                  </div>
                  <form action={deleteStory}>
                    <input type="hidden" name="storyId" value={s.id} />
                    <button type="submit" className="story-delete">Smazat</button>
                  </form>
                </div>
              ))}
            </div>
          </>
        )}

        {stories.length === 0 && (
          <div className="stories-empty">
            Zatim zadne stories. Nahrej prvni!
          </div>
        )}
      </div>
    </>
  );
}
