'use client';

import { useState } from 'react';

export default function GcalBackfillButton() {
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [result, setResult] = useState('');

  async function handleClick() {
    setStatus('loading');
    try {
      const res = await fetch('/api/gcal/backfill', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setResult(`${data.pushed} z ${data.total} rezervaci propsano do GCal`);
        setStatus('done');
      } else {
        setResult(data.error || 'Chyba');
        setStatus('error');
      }
    } catch (e) {
      setResult(String(e));
      setStatus('error');
    }
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <button
        onClick={handleClick}
        disabled={status === 'loading'}
        className="st-btn-sm st-btn-assign"
        style={{ whiteSpace: 'nowrap' }}
      >
        {status === 'loading' ? 'Synchronizuji...' : 'Sync rezervaci do GCal'}
      </button>
      {result && (
        <span style={{ fontSize: 11, color: status === 'error' ? 'var(--red)' : 'var(--green)' }}>
          {result}
        </span>
      )}
    </span>
  );
}
