'use client';

import { useState, useEffect, useCallback, useTransition, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { updateBookingStatus, rescheduleBooking } from '@/lib/booking-actions';

interface GirlOption {
  id: number;
  name: string;
  locationName: string | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  isWorking: boolean;
}

interface MenuState {
  x: number;
  y: number;
  bookingId: number;
  bookingDate: string;
  bookingStart: string;
  girlId: number;
  girlName: string;
  status: string;
}

const STATUS_LABELS: Record<string, string> = {
  confirmed: 'Potvrzeno',
  pending: 'Ceka',
  in_progress: 'Probiha',
  no_show: 'Neprisel',
  cancelled_girl: 'Zruseno divkou',
  cancelled_client: 'Zruseno klientem',
  declined: 'Odmitnuto',
  completed: 'Dokonceno',
};

type ModalMode = 'move' | 'reassign' | null;

interface ModalState {
  bookingId: number;
  date: string;
  currentTime: string;
  currentGirlId: number;
  currentGirlName: string;
}

interface Props {
  date: string;
  girls: GirlOption[];
}

// 15-min time slots from 10:00 to 22:45
const TIME_OPTIONS: string[] = [];
for (let h = 10; h < 23; h++) {
  for (let m = 0; m < 60; m += 15) {
    TIME_OPTIONS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
}

export default function CalendarContextMenu({ date, girls }: Props) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [newTime, setNewTime] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newGirlId, setNewGirlId] = useState(0);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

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
    const bookingStatus = booking.dataset.bookingStatus ?? 'confirmed';
    // Week view stores date per-booking; day view uses the page date prop
    const bookingDate = booking.dataset.bookingDate ?? date;

    const meta = booking.querySelector('.cal-bk-meta');
    // Day view: time in .cal-bk-meta; Week view: time in .cal-wg-mini-t
    const timeEl = meta ?? booking.querySelector('.cal-wg-mini-t');
    const timeText = timeEl?.textContent?.match(/(\d{2}:\d{2})/)?.[1] ?? '';

    // Position menu, keep within viewport
    const menuW = 220, menuH = 320;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 10);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 10);

    setMenu({ x, y, bookingId, bookingDate, bookingStart: timeText, girlId, girlName, status: bookingStatus });
  }, [date]);

  const handleClick = useCallback((e: MouseEvent) => {
    if (menu && !(e.target as HTMLElement).closest('.ctx-menu')) {
      setMenu(null);
    }
  }, [menu]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      setMenu(null);
      setModalMode(null);
      setModal(null);
    }
  }, []);

  // Long-press for mobile (500ms hold = context menu)
  const touchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchMoved = useRef(false);

  const handleTouchStart = useCallback((e: TouchEvent) => {
    const booking = (e.target as HTMLElement).closest('[data-booking-id]') as HTMLElement | null;
    if (!booking) return;

    touchMoved.current = false;
    touchTimer.current = setTimeout(() => {
      if (touchMoved.current) return;
      e.preventDefault();
      const touch = e.touches[0];
      // Synthesize a contextmenu-like event
      const fakeEvent = new MouseEvent('contextmenu', {
        clientX: touch.clientX,
        clientY: touch.clientY,
        bubbles: true,
      });
      Object.defineProperty(fakeEvent, 'target', { value: e.target });
      handleContextMenu(fakeEvent);
      // Vibrate if available
      navigator.vibrate?.(30);
    }, 500);
  }, [handleContextMenu]);

  const handleTouchMove = useCallback(() => {
    touchMoved.current = true;
    if (touchTimer.current) { clearTimeout(touchTimer.current); touchTimer.current = null; }
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (touchTimer.current) { clearTimeout(touchTimer.current); touchTimer.current = null; }
  }, []);

  useEffect(() => {
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchmove', handleTouchMove, { passive: true });
    document.addEventListener('touchend', handleTouchEnd);
    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
    };
  }, [handleContextMenu, handleClick, handleKeyDown, handleTouchStart, handleTouchMove, handleTouchEnd]);

  // Open modal for move/reassign
  const openModal = (mode: 'move' | 'reassign') => {
    if (!menu) return;
    setModal({
      bookingId: menu.bookingId,
      date: menu.bookingDate,
      currentTime: menu.bookingStart,
      currentGirlId: menu.girlId,
      currentGirlName: menu.girlName,
    });
    setNewTime(menu.bookingStart);
    setNewDate(menu.bookingDate);
    setNewGirlId(menu.girlId);
    setModalMode(mode);
    setMenu(null);
  };

  const handleEdit = () => {
    if (!menu) return;
    router.push(`/booking/calendar?date=${menu.bookingDate}&detail=${menu.bookingId}`);
    setMenu(null);
  };

  const handleCompleted = () => {
    if (!menu) return;
    const id = menu.bookingId;
    setMenu(null);
    startTransition(async () => {
      await updateBookingStatus(id, 'completed');
      router.refresh();
    });
  };

  const handleNoShow = () => {
    if (!menu) return;
    const id = menu.bookingId;
    const startTime = menu.bookingStart; // "HH:MM"
    setMenu(null);

    // Compare current Prague time with booking start
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
    const [sh, sm] = startTime.split(':').map(Number);
    const bookingStart = new Date(now);
    bookingStart.setHours(sh, sm, 0, 0);

    const diffMin = Math.floor((now.getTime() - bookingStart.getTime()) / 60000);

    let msg: string;
    if (diffMin < 0) {
      msg = `Rezervace jeste nezacala (zacina v ${startTime}). Opravdu oznacit jako neprisel?`;
    } else if (diffMin < 15) {
      msg = `Rezervace zacala teprve pred ${diffMin} minutami. Klient muze mit zpozdeni. Opravdu oznacit jako neprisel?`;
    } else {
      msg = 'Oznacit jako "Neprisel"? Klient dostane penalizaci.';
    }

    if (!confirm(msg)) return;
    startTransition(async () => {
      await updateBookingStatus(id, 'no_show');
      router.refresh();
    });
  };

  const handleCancelledGirl = () => {
    if (!menu) return;
    const id = menu.bookingId;
    setMenu(null);
    const reason = prompt('Duvod zruseni divkou:');
    if (reason === null) return; // user clicked Cancel
    startTransition(async () => {
      await updateBookingStatus(id, 'cancelled_girl', reason || 'Zruseno divkou');
      router.refresh();
    });
  };

  const handleCancelledClient = () => {
    if (!menu) return;
    const id = menu.bookingId;
    setMenu(null);
    const reason = prompt('Duvod zruseni klientem:');
    if (reason === null) return;
    startTransition(async () => {
      await updateBookingStatus(id, 'cancelled_client', reason || 'Zruseno klientem');
      router.refresh();
    });
  };

  const handleRestore = () => {
    if (!menu) return;
    const id = menu.bookingId;
    setMenu(null);
    startTransition(async () => {
      await updateBookingStatus(id, 'confirmed');
      router.refresh();
    });
  };

  const handleConfirm = () => {
    if (!modal) return;
    startTransition(async () => {
      if (modalMode === 'reassign' && newGirlId !== modal.currentGirlId) {
        // Reassign = update girl_id + optionally time
        const res = await fetch('/api/booking/reassign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookingId: modal.bookingId,
            newGirlId,
            newDate,
            newStartTime: newTime,
          }),
        });
        const data = await res.json();
        if (data.error) {
          alert(data.error);
          return;
        }
      } else {
        // Move = same girl, new time/date
        const result = await rescheduleBooking(modal.bookingId, newDate, newTime);
        if ('error' in result) {
          alert(result.error);
          return;
        }
      }
      setModal(null);
      setModalMode(null);
      router.refresh();
    });
  };

  const closeModal = () => {
    setModal(null);
    setModalMode(null);
  };

  // Generate date options (today + 6 days)
  const dateOptions: { value: string; label: string }[] = [];
  const baseDate = new Date(date + 'T12:00:00');
  const dayNames = ['Ne', 'Po', 'Ut', 'St', 'Ct', 'Pa', 'So'];
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    dateOptions.push({
      value: iso,
      label: `${dayNames[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.${i === 0 ? ' (dnes)' : ''}`,
    });
  }

  const selectedGirl = girls.find((g) => g.id === newGirlId);

  return (
    <>
      {/* Context menu */}
      {menu && (() => {
        const s = menu.status;
        const isActive = ['confirmed', 'pending', 'in_progress'].includes(s);
        const isCancelled = ['cancelled_client', 'cancelled_girl', 'declined'].includes(s);
        const isNoShow = s === 'no_show';
        const isCompleted = s === 'completed';
        const showNav = !isCompleted && !isCancelled;

        return (
        <div className="ctx-menu" style={{ left: menu.x, top: menu.y }}>
          <div className="ctx-header">{menu.girlName} — {menu.bookingStart} · {STATUS_LABELS[s] ?? s}</div>

          {/* Detail — always */}
          <button className="ctx-item" onClick={handleEdit}>
            <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z"/><path fillRule="evenodd" d="M.664 10.59a1.651 1.651 0 010-1.186A10.004 10.004 0 0110 3c4.257 0 7.893 2.66 9.336 6.41.147.381.146.804 0 1.186A10.004 10.004 0 0110 17c-4.257 0-7.893-2.66-9.336-6.41z" clipRule="evenodd"/></svg>
            Detail
          </button>

          {/* Move / Reassign — only for active bookings */}
          {showNav && (
            <>
              <button className="ctx-item" onClick={() => openModal('move')}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-13a.75.75 0 00-1.5 0v5c0 .414.336.75.75.75h4a.75.75 0 000-1.5h-3.25V5z" clipRule="evenodd"/></svg>
                Posunout cas
              </button>
              <button className="ctx-item" onClick={() => openModal('reassign')}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path d="M13 6a3 3 0 11-6 0 3 3 0 016 0zM18 8a2 2 0 11-4 0 2 2 0 014 0zM14 15a4 4 0 00-8 0v3h8v-3zM6 8a2 2 0 11-4 0 2 2 0 014 0zM16 18v-3a5.972 5.972 0 00-.75-2.906A3.005 3.005 0 0119 15v3h-3zM4.75 12.094A5.973 5.973 0 004 15v3H1v-3a3 3 0 013.75-2.906z"/></svg>
                Prehodit na jinou divku
              </button>
            </>
          )}

          {/* Status actions for active bookings (confirmed/pending/in_progress) */}
          {isActive && (
            <>
              <div className="ctx-sep" />
              <button className="ctx-item ctx-success" onClick={handleCompleted}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd"/></svg>
                Prisel
              </button>
              <button className="ctx-item ctx-warn" onClick={handleNoShow}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd"/></svg>
                Neprisel
              </button>
              <button className="ctx-item ctx-purple" onClick={handleCancelledGirl}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z"/></svg>
                Zruseno divkou
              </button>
              <div className="ctx-sep" />
              <button className="ctx-item ctx-danger" onClick={handleCancelledClient}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 101.5.06l.3-7.5z" clipRule="evenodd"/></svg>
                Zrusit klientem
              </button>
            </>
          )}

          {/* no_show: allow correction */}
          {isNoShow && (
            <>
              <div className="ctx-sep" />
              <button className="ctx-item ctx-success" onClick={handleCompleted}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd"/></svg>
                Vratit — Prisel
              </button>
              <button className="ctx-item ctx-purple" onClick={handleCancelledGirl}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z"/></svg>
                Vratit — Zruseno divkou
              </button>
              <div className="ctx-sep" />
              <button className="ctx-item ctx-danger" onClick={handleCancelledClient}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.52.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 101.5.06l.3-7.5z" clipRule="evenodd"/></svg>
                Zrusit klientem
              </button>
            </>
          )}

          {/* Cancelled/declined: allow restore */}
          {isCancelled && (
            <>
              <div className="ctx-sep" />
              <button className="ctx-item ctx-success" onClick={handleRestore}>
                <svg className="ctx-svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M15.312 11.424a5.5 5.5 0 01-9.201 2.466l-.312-.311h2.433a.75.75 0 000-1.5H4.598a.75.75 0 00-.75.75v3.634a.75.75 0 001.5 0v-2.033l.312.311a7 7 0 0011.712-3.138.75.75 0 00-1.449-.39zm-10.624-3.85a5.5 5.5 0 019.201-2.465l.312.31H11.77a.75.75 0 000 1.5h3.634a.75.75 0 00.75-.75V2.535a.75.75 0 00-1.5 0v2.034l-.312-.311A7 7 0 002.63 7.396a.75.75 0 101.45.389z" clipRule="evenodd"/></svg>
                Obnovit rezervaci
              </button>
            </>
          )}

          {/* completed: no status actions, only detail */}
        </div>
        );
      })()}

      {/* Move / Reassign modal */}
      {modal && modalMode && (
        <div className="ctx-overlay" onClick={closeModal}>
          <div className="ctx-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{modalMode === 'reassign' ? 'Prehodit na jinou divku' : 'Posunout rezervaci'}</h3>
            <p className="ctx-modal-sub">
              Aktualne: {modal.currentGirlName}, {modal.currentTime}
            </p>

            {/* Girl selector (reassign mode) */}
            {modalMode === 'reassign' && (
              <label className="ctx-label">
                Divka:
                <div className="ctx-girls">
                  {girls.filter((g) => g.isWorking).map((g) => (
                    <button
                      key={g.id}
                      className={`ctx-girl-btn${g.id === newGirlId ? ' active' : ''}`}
                      onClick={() => setNewGirlId(g.id)}
                    >
                      <span className="ctx-girl-name">{g.name}</span>
                      {g.locationName && (
                        <span className="ctx-girl-loc">{g.locationName}</span>
                      )}
                      {g.shiftStart && (
                        <span className="ctx-girl-shift">{g.shiftStart}-{g.shiftEnd}</span>
                      )}
                    </button>
                  ))}
                </div>
              </label>
            )}

            {/* Date selector */}
            <label className="ctx-label">
              Den:
              <div className="ctx-date-row">
                {dateOptions.map((d) => (
                  <button
                    key={d.value}
                    className={`ctx-date-btn${d.value === newDate ? ' active' : ''}`}
                    onClick={() => setNewDate(d.value)}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </label>

            {/* Time selector */}
            <label className="ctx-label">
              Cas:
              <div className="ctx-time-grid">
                {TIME_OPTIONS.filter((t) => {
                  // Filter to girl's shift if available
                  if (selectedGirl?.shiftStart && selectedGirl?.shiftEnd) {
                    return t >= selectedGirl.shiftStart && t < selectedGirl.shiftEnd;
                  }
                  return true;
                }).map((t) => (
                  <button
                    key={t}
                    className={`ctx-time-btn${t === newTime ? ' active' : ''}${t === modal.currentTime && newDate === modal.date ? ' current' : ''}`}
                    onClick={() => setNewTime(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </label>

            <div className="ctx-modal-btns">
              <button className="ctx-btn-cancel" onClick={closeModal}>
                Zrusit
              </button>
              <button
                className="ctx-btn-confirm"
                onClick={handleConfirm}
                disabled={isPending || (newTime === modal.currentTime && newDate === modal.date && newGirlId === modal.currentGirlId)}
              >
                {isPending ? 'Ukladam...' : modalMode === 'reassign' ? 'Prehodit' : 'Presunout'}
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
  min-width: 220px;
  background: var(--bg-elev, #1e1a22);
  border: 1px solid var(--line, #333);
  border-radius: 10px;
  padding: 4px 0;
  box-shadow: 0 8px 30px rgba(0,0,0,0.5);
  animation: ctx-in 0.12s ease-out;
}
@keyframes ctx-in {
  from { opacity: 0; transform: scale(0.95) translateY(-4px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}
.ctx-header {
  padding: 8px 16px 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--dim, #888);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.ctx-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 16px;
  background: none;
  border: none;
  color: var(--text, #eee);
  font-size: 13px;
  cursor: pointer;
  text-align: left;
  transition: background 0.1s;
}
.ctx-item:hover { background: rgba(255,255,255,0.08); }
.ctx-success { color: var(--green, #22c55e); }
.ctx-success:hover { background: rgba(34,197,94,0.12); }
.ctx-warn { color: var(--orange, #f59e0b); }
.ctx-warn:hover { background: rgba(245,158,11,0.12); }
.ctx-purple { color: var(--pink, #d946ef); }
.ctx-purple:hover { background: rgba(217,70,239,0.12); }
.ctx-danger { color: var(--red, #ef4444); }
.ctx-danger:hover { background: rgba(239,68,68,0.12); }
.ctx-svg { width: 16px; height: 16px; flex-shrink: 0; }
.ctx-sep { height: 1px; background: var(--line, #333); margin: 4px 0; }

/* Modal */
.ctx-overlay {
  position: fixed; inset: 0; z-index: 10000;
  background: rgba(0,0,0,0.6);
  display: flex; align-items: center; justify-content: center;
  animation: ctx-fade 0.15s ease-out;
}
@keyframes ctx-fade { from { opacity: 0; } to { opacity: 1; } }
.ctx-modal {
  background: var(--bg-elev, #1e1a22);
  border: 1px solid var(--line, #333);
  border-radius: 14px;
  padding: 24px;
  min-width: 360px;
  max-width: 480px;
  max-height: 80vh;
  overflow-y: auto;
  animation: ctx-in 0.15s ease-out;
}
.ctx-modal h3 { font-size: 16px; font-weight: 700; margin: 0 0 4px; }
.ctx-modal-sub { font-size: 13px; color: var(--dim, #888); margin: 0 0 20px; }
.ctx-label {
  display: block; font-size: 12px; font-weight: 600;
  color: var(--dim, #888); margin-bottom: 16px;
  text-transform: uppercase; letter-spacing: 0.5px;
}

/* Girl buttons */
.ctx-girls { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.ctx-girl-btn {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 14px;
  background: var(--bg-soft, #16131a);
  border: 2px solid transparent;
  border-radius: 10px;
  cursor: pointer; color: var(--text, #eee);
  font-size: 13px; text-align: left;
  transition: border-color 0.15s, background 0.15s;
}
.ctx-girl-btn:hover { background: rgba(255,255,255,0.05); }
.ctx-girl-btn.active { border-color: var(--coral, #f97066); background: rgba(249,112,102,0.08); }
.ctx-girl-name { font-weight: 600; }
.ctx-girl-loc {
  font-size: 11px; padding: 2px 6px; border-radius: 4px;
  background: rgba(96,165,250,0.12); color: var(--blue, #60a5fa);
}
.ctx-girl-shift { font-size: 11px; color: var(--green, #4ade80); margin-left: auto; }

/* Date row */
.ctx-date-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.ctx-date-btn {
  padding: 6px 12px; border-radius: 8px;
  background: var(--bg-soft, #16131a);
  border: 2px solid transparent;
  color: var(--text, #eee); font-size: 12px;
  cursor: pointer; transition: border-color 0.15s;
}
.ctx-date-btn:hover { background: rgba(255,255,255,0.05); }
.ctx-date-btn.active { border-color: var(--coral, #f97066); background: rgba(249,112,102,0.08); }

/* Time grid */
.ctx-time-grid {
  display: grid; grid-template-columns: repeat(4, 1fr);
  gap: 4px; margin-top: 8px; max-height: 180px; overflow-y: auto;
}
.ctx-time-btn {
  padding: 7px 4px; border-radius: 6px;
  background: var(--bg-soft, #16131a);
  border: 2px solid transparent;
  color: var(--text, #eee); font-size: 12px; font-variant-numeric: tabular-nums;
  cursor: pointer; text-align: center; transition: border-color 0.15s;
}
.ctx-time-btn:hover { background: rgba(255,255,255,0.05); }
.ctx-time-btn.active { border-color: var(--coral, #f97066); background: rgba(249,112,102,0.08); font-weight: 700; }
.ctx-time-btn.current { color: var(--dim, #888); }

/* Buttons */
.ctx-modal-btns { display: flex; gap: 10px; justify-content: flex-end; margin-top: 8px; }
.ctx-btn-cancel {
  padding: 10px 18px; background: none;
  border: 1px solid var(--line, #333); border-radius: 8px;
  color: var(--dim, #888); cursor: pointer; font-size: 13px;
}
.ctx-btn-cancel:hover { background: rgba(255,255,255,0.05); }
.ctx-btn-confirm {
  padding: 10px 24px; background: var(--coral, #f97066);
  border: none; border-radius: 8px;
  color: #fff; font-weight: 600; cursor: pointer; font-size: 13px;
}
.ctx-btn-confirm:hover { opacity: 0.9; }
.ctx-btn-confirm:disabled { opacity: 0.4; cursor: not-allowed; }

@media (max-width: 500px) {
  .ctx-menu {
    left: 50% !important; top: auto !important; bottom: 0;
    transform: translateX(-50%);
    min-width: calc(100vw - 16px);
    border-radius: 14px 14px 0 0;
    padding-bottom: 20px;
    max-height: 70vh; overflow-y: auto;
  }
  .ctx-modal {
    min-width: 0; width: calc(100vw - 24px);
    max-height: 85vh; padding: 20px 16px;
  }
  .ctx-time-grid { grid-template-columns: repeat(3, 1fr); }
}
`;
