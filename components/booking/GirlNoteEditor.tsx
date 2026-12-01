'use client';

import { useState, useTransition } from 'react';
import { upsertGirlNote } from '@/lib/girl-notes-actions';

interface Props {
  clientId: number;
  initialNote: string | null;
}

export default function GirlNoteEditor({ clientId, initialNote }: Props) {
  const [note, setNote] = useState(initialNote ?? '');
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    startTransition(async () => {
      const result = await upsertGirlNote(clientId, note);
      if ('ok' in result) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    });
  }

  return (
    <div style={{ padding: '10px 14px', borderTop: '1px solid var(--line)' }}>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '6px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
        Moje poznamka ke klientovi
      </div>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Soukroma poznamka (vidi jen ty a admin)..."
        rows={2}
        style={{
          width: '100%', padding: '8px 10px', fontSize: '13px',
          background: 'var(--bg-soft)', border: '1px solid var(--line)',
          borderRadius: '8px', color: 'var(--text)', resize: 'vertical',
        }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
        <button
          onClick={handleSave}
          disabled={isPending}
          style={{
            padding: '5px 14px', fontSize: '12px', fontWeight: 600,
            background: 'var(--accent)', color: '#fff', border: 'none',
            borderRadius: '6px', cursor: isPending ? 'wait' : 'pointer',
            opacity: isPending ? 0.6 : 1,
          }}
        >
          {isPending ? 'Ukladam...' : 'Ulozit'}
        </button>
        {saved && (
          <span style={{ fontSize: '12px', color: '#4ade80' }}>Ulozeno</span>
        )}
      </div>
    </div>
  );
}
