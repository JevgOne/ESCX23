'use client';

import { useState } from 'react';

export default function ContactsSyncButton() {
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [result, setResult] = useState('');

  async function handleClick() {
    setStatus('loading');
    let totalCreated = 0;
    let totalUpdated = 0;
    let totalSkipped = 0;
    let totalContacts = 0;
    let pageToken: string | undefined;
    let pageNum = 0;

    try {
      do {
        pageNum++;
        setResult(`Stranka ${pageNum}... (${totalContacts} kontaktu)`);

        const res = await fetch('/api/contacts/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pageToken }),
        });

        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) {
          const text = await res.text();
          setResult(`Server vratil nečekany format (${res.status}): ${text.substring(0, 100)}`);
          setStatus('error');
          return;
        }

        const data = await res.json();
        if (!data.success) {
          setResult(data.error || 'Chyba');
          setStatus('error');
          return;
        }

        totalCreated += data.created ?? 0;
        totalUpdated += data.updated ?? 0;
        totalSkipped += data.skipped ?? 0;
        totalContacts += data.pageContacts ?? 0;
        pageToken = data.nextPageToken;
      } while (pageToken);

      setResult(`${totalCreated} novych, ${totalUpdated} aktualizovanych (z ${totalContacts} kontaktu)`);
      setStatus('done');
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
