'use client';

import { useState } from 'react';

export default function ContactsSyncButton() {
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [result, setResult] = useState('');

  async function handleClick() {
    setStatus('loading');
    try {
      const res = await fetch('/api/contacts/sync', { method: 'POST' });
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        const text = await res.text();
        setResult(`Server vratil nečekany format (${res.status}): ${text.substring(0, 100)}`);
        setStatus('error');
        return;
      }
      const data = await res.json();
      if (data.success) {
        setResult(`${data.created} novych, ${data.updated} aktualizovanych (z ${data.total} kontaktu)`);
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
        {status === 'loading' ? 'Importuji...' : 'Importovat kontakty'}
      </button>
      {result && (
        <span style={{ fontSize: 11, color: status === 'error' ? 'var(--red)' : 'var(--green)' }}>
          {result}
        </span>
      )}
    </span>
  );
}
