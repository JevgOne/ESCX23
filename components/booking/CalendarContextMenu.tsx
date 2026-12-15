'use client';

import { useState, useEffect, useCallback, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { updateBookingStatus, rescheduleBooking } from '@/lib/booking-actions';

const GRID_START_HOUR = 10;
const SLOT_HEIGHT = 40; // px per 30 min

interface MenuState {
  x: number;
  y: number;
  bookingId: number;
  bookingDate: string;
  bookingStart: string;
  girlId: number;
  girlName: string;
}

interface MoveState {
  bookingId: number;
  date: string;
  currentTime: string;
  girlName: string;
}

export default function CalendarContextMenu({ date }: { date: string }) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [moveModal, setMoveModal] = useState<MoveState | null>(null);
  const [newTime, setNewTime] = useState('');
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  // Generate time options (15-min increments, 10:00 - 22:45)
  const timeOptions: string[] = [];
  for (let h = 10; h < 23; h++) {
    for (let m = 0; m < 60; m += 15) {
      timeOptions.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
  }

  // Right-click on booking block
  const handleContextMenu = useCallback((e: MouseEvent) => {
    const booking = (e.target as HTMLElement).closest('[data-booking-id]') as HTMLElement | null;
    if (!booking) return;

    e.preventDefault();
    e.stopPropagation();

    const bookingId = Number(booking.dataset.bookingId);
    if (!bookingId) return;

    const col = booking.closest('[data-girl-id]') as HTMLElement | null;
    const girlId = col ? Number(col.dataset.girlId) : 0;
    const girlName = col?.dataset.girlName ?? '';

    // Get booking time from the meta text
    const meta = booking.querySelector('.cal-bk-meta');
    const timeText = meta?.textContent?.match(/(\d{2}:\d{2})/)?.[1] ?? '';

    setMenu({
      x: e.clientX,
      y: e.clientY,
      bookingId,
      bookingDate: date,
      bookingStart: timeText,
      girlId,
      girlName,
    });
  }, [date]);

  // Close menu on click anywhere
  const handleClick = useCallback(() => {
    if (menu) setMenu(null);
  }, [menu]);

  // Close on Escape
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      setMenu(null);
      setMoveModal(null);
    }
  }, []);

  useEffect(() => {
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('click', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('click', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleContextMenu, handleClick, handleKeyDown]);

  // Actions
  const handleEdit = () => {
    if (!menu) return;
    router.push(`/booking/calendar?date=${date}&detail=${menu.bookingId}`);
    setMenu(null);
  };

  const handleMove = () => {
    if (!menu) return;
    setMoveModal({
      bookingId: menu.bookingId,
      date: menu.bookingDate,
      currentTime: menu.bookingStart,
      girlName: menu.girlName,
    });
    setNewTime(menu.bookingStart);
    setMenu(null);
  };

  const handleDelete = () => {
    if (!menu) return;
    const id = menu.bookingId;
    setMenu(null);
    if (!confirm('Opravdu smazat tuto rezervaci?')) return;
    startTransition(async () => {
      await updateBookingStatus(id, 'cancelled_client', 'Smazano z kalendare');
      router.refresh();
    });
  };

  const handleMoveConfirm = () => {
    if (!moveModal || !newTime) return;
    startTransition(async () => {
      const result = await rescheduleBooking(moveModal.bookingId, moveModal.date, newTime);
      if ('error' in result) {
        alert(result.error);
      } else {
        setMoveModal(null);
        router.refresh();
      }
    });
  };

  return (
    <>
      {/* Context menu */}
      {menu && (
        <div
          className="ctx-menu"
          style={{ left: menu.x, top: menu.y }}
        >
          <button className="ctx-item" onClick={handleEdit}>
            <span className="ctx-icon">📋</span> Zobrazit detail
          </button>
          <button className="ctx-item" onClick={handleMove}>
            <span className="ctx-icon">🕐</span> Posunout
          </button>
          <div className="ctx-sep" />
          <button className="ctx-item ctx-danger" onClick={handleDelete}>
            <span className="ctx-icon">🗑</span> Smazat
          </button>
        </div>
      )}

      {/* Move modal */}
      {moveModal && (
        <div className="ctx-overlay" onClick={() => setMoveModal(null)}>
          <div className="ctx-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Posunout rezervaci</h3>
            <p className="ctx-modal-sub">{moveModal.girlName} — {moveModal.date}</p>
            <label className="ctx-label">
              Novy cas:
              <select
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="ctx-select"
              >
                {timeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                    {t === moveModal.currentTime ? ' (aktualni)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="ctx-modal-btns">
              <button className="ctx-btn-cancel" onClick={() => setMoveModal(null)}>
                Zrusit
              </button>
              <button
                className="ctx-btn-confirm"
                onClick={handleMoveConfirm}
                disabled={isPending || newTime === moveModal.currentTime}
              >
                {isPending ? 'Presunuji...' : 'Presunout'}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{CTX_STYLES}</style>
    </>
  );
}

const CTX_STYLES = `
.ctx-menu {
  position: fixed;
  z-index: 9999;
  min-width: 180px;
  background: var(--bg-elev, #1e1a22);
  border: 1px solid var(--line, #333);
  border-radius: 10px;
  padding: 6px 0;
  box-shadow: 0 8px 30px rgba(0,0,0,0.5);
  animation: ctx-in 0.12s ease-out;
}
@keyframes ctx-in {
  from { opacity: 0; transform: scale(0.95); }
  to { opacity: 1; transform: scale(1); }
}
.ctx-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 16px;
  background: none;
  border: none;
  color: var(--text, #eee);
  font-size: 13px;
  cursor: pointer;
  text-align: left;
}
.ctx-item:hover {
  background: rgba(255,255,255,0.08);
}
.ctx-danger {
  color: var(--red, #ef4444);
}
.ctx-danger:hover {
  background: rgba(239,68,68,0.12);
}
.ctx-icon {
  font-size: 15px;
  width: 20px;
  text-align: center;
}
.ctx-sep {
  height: 1px;
  background: var(--line, #333);
  margin: 4px 0;
}

/* Move modal */
.ctx-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  background: rgba(0,0,0,0.6);
  display: flex;
  align-items: center;
  justify-content: center;
}
.ctx-modal {
  background: var(--bg-elev, #1e1a22);
  border: 1px solid var(--line, #333);
  border-radius: 14px;
  padding: 24px;
  min-width: 300px;
  max-width: 400px;
}
.ctx-modal h3 {
  font-size: 16px;
  font-weight: 700;
  margin: 0 0 4px;
}
.ctx-modal-sub {
  font-size: 13px;
  color: var(--dim, #888);
  margin: 0 0 20px;
}
.ctx-label {
  display: block;
  font-size: 13px;
  color: var(--dim, #888);
  margin-bottom: 16px;
}
.ctx-select {
  display: block;
  width: 100%;
  margin-top: 6px;
  padding: 10px 12px;
  background: var(--bg-soft, #16131a);
  color: var(--text, #eee);
  border: 1px solid var(--line, #333);
  border-radius: 8px;
  font-size: 14px;
}
.ctx-modal-btns {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
}
.ctx-btn-cancel {
  padding: 8px 16px;
  background: none;
  border: 1px solid var(--line, #333);
  border-radius: 8px;
  color: var(--dim, #888);
  cursor: pointer;
  font-size: 13px;
}
.ctx-btn-cancel:hover { background: rgba(255,255,255,0.05); }
.ctx-btn-confirm {
  padding: 8px 20px;
  background: var(--coral, #f97066);
  border: none;
  border-radius: 8px;
  color: #fff;
  font-weight: 600;
  cursor: pointer;
  font-size: 13px;
}
.ctx-btn-confirm:hover { opacity: 0.9; }
.ctx-btn-confirm:disabled { opacity: 0.5; cursor: not-allowed; }
`;
