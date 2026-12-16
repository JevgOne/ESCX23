/**
 * STUDIOFLOW — Client Detail Card (Modern Redesign v2)
 * Server Component: client profile, stats, contact, girl preferences, booking history.
 */

import { notFound } from 'next/navigation';
import {
  getClientDetail,
  getClientBookingHistory,
  getClientGirlStats,
  getClientContacts,
} from '@/lib/client-queries';
import type { ClientContact } from '@/lib/client-queries';
import { getCurrentUser } from '@/lib/auth';
import { auditClientDecrypt } from '@/lib/audit';
import ClientNotes from '@/components/booking/ClientNotes';
import ClientTrustActions from '@/components/booking/ClientTrustActions';
import ContactSection from '@/components/booking/ContactSection';
import ClientDuplicates from '@/components/booking/ClientDuplicates';
import { visitsUntilNextDiscount } from '@/lib/booking-loyalty';
import { getAllGirlNotesForClient } from '@/lib/girl-notes-actions';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ id: string }>;
}

const TRUST_META: Record<string, { label: string; desc: string; color: string; bg: string; level: number }> = {
  vip:      { label: 'VIP',      desc: '10+ navstev, 0 no-show',           color: '#fbbf24', bg: 'rgba(251,191,36,0.15)', level: 4 },
  regular:  { label: 'Staly',    desc: '5+ navstev, spolehlivy',           color: '#4ade80', bg: 'rgba(74,222,128,0.12)', level: 3 },
  verified: { label: 'Overeny',  desc: '2+ navstevy, dorazil na rezervaci', color: '#60a5fa', bg: 'rgba(96,165,250,0.12)', level: 2 },
  new:      { label: 'Novy',     desc: 'Prvni rezervace, bez historie',    color: '#a78bfa', bg: 'rgba(167,139,250,0.12)', level: 1 },
};

const TRUST_GRADIENT: Record<string, string> = {
  vip:      'linear-gradient(90deg, #fbbf24, #f59e0b)',
  regular:  'linear-gradient(90deg, #4ade80, #22c55e)',
  verified: 'linear-gradient(90deg, #60a5fa, #3b82f6)',
  new:      'linear-gradient(90deg, #a78bfa, #8b5cf6)',
};

const CHANNEL_LABELS: Record<string, string> = {
  phone: 'TEL', telegram: 'TG', whatsapp: 'WA', admin: 'ADM', sms: 'SMS',
};

const STATUS_META: Record<string, { label: string; color: string; bg: string; icon: string }> = {
  completed:        { label: 'Dokonceno',  color: '#4ade80', bg: 'rgba(74,222,128,0.10)', icon: '✓' },
  confirmed:        { label: 'Potvrzeno',  color: '#4ade80', bg: 'rgba(74,222,128,0.10)', icon: '✓' },
  in_progress:      { label: 'Probiha',    color: '#2dd4bf', bg: 'rgba(45,212,191,0.10)', icon: '▶' },
  pending:          { label: 'Ceka',       color: '#fbbf24', bg: 'rgba(251,191,36,0.10)', icon: '⏳' },
  no_show:          { label: 'No-show',    color: '#ef4444', bg: 'rgba(239,68,68,0.10)', icon: '✗' },
  cancelled_client: { label: 'Zruseno',    color: '#6a5e72', bg: 'rgba(106,94,114,0.10)', icon: '–' },
  cancelled_girl:   { label: 'Zruseno',    color: '#6a5e72', bg: 'rgba(106,94,114,0.10)', icon: '–' },
  declined:         { label: 'Odmitnuto',  color: '#6a5e72', bg: 'rgba(106,94,114,0.10)', icon: '–' },
  expired:          { label: 'Expirovano', color: '#6a5e72', bg: 'rgba(106,94,114,0.10)', icon: '–' },
  rescheduled:      { label: 'Presunuto',  color: '#fbbf24', bg: 'rgba(251,191,36,0.10)', icon: '↻' },
};

function fmtDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}

function fmtRelativeDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Dnes';
  if (diffDays === 1) return 'Vcera';
  if (diffDays < 7) return `Pred ${diffDays} dny`;
  if (diffDays < 30) return `Pred ${Math.floor(diffDays / 7)} tydny`;
  if (diffDays < 365) return `Pred ${Math.floor(diffDays / 30)} mesici`;
  return fmtDate(dateStr);
}

const CONTACT_CHANNEL_META: Record<string, { icon: string; label: string; color: string; bg: string }> = {
  phone:    { icon: 'T',  label: 'Telefon',  color: '#4ade80', bg: 'rgba(74,222,128,0.12)' },
  whatsapp: { icon: 'WA', label: 'WhatsApp', color: '#25D366', bg: 'rgba(37,211,102,0.12)' },
  telegram: { icon: 'TG', label: 'Telegram', color: '#229ED9', bg: 'rgba(34,158,217,0.12)' },
  email:    { icon: '@',  label: 'Email',    color: '#60a5fa', bg: 'rgba(96,165,250,0.12)' },
};

function ContactRow({
  contact,
  isAdmin,
  telegramActive,
  telegramLastInteraction,
}: {
  contact: ClientContact;
  isAdmin: boolean;
  telegramActive: boolean;
  telegramLastInteraction: string | null;
}) {
  const meta = CONTACT_CHANNEL_META[contact.channel] ?? CONTACT_CHANNEL_META.phone;
  const displayValue = isAdmin ? contact.valueDecrypted : null;

  return (
    <div className="mc-contact-row">
      <span className="mc-contact-icon" style={{ background: meta.bg, color: meta.color }}>{meta.icon}</span>
      <div className="mc-contact-content">
        <span className="mc-contact-label">
          {meta.label}
          {contact.label ? ` (${contact.label})` : ''}
          {contact.isPrimary && <span className="mc-primary-tag">PRIMARY</span>}
        </span>
        {displayValue ? (
          contact.channel === 'phone' || contact.channel === 'whatsapp' ? (
            <a href={`tel:${displayValue}`} className="mc-contact-value mc-link-accent">{displayValue}</a>
          ) : contact.channel === 'email' ? (
            <a href={`mailto:${displayValue}`} className="mc-contact-value" style={{ color: '#60a5fa', textDecoration: 'none' }}>{displayValue}</a>
          ) : (
            <span className="mc-contact-value" style={{ color: meta.color }}>
              {contact.telegramUsername ? `@${contact.telegramUsername}` : displayValue}
            </span>
          )
        ) : contact.valueEncrypted ? (
          <span className="mc-encrypted">sifrovano</span>
        ) : (
          <span className="mc-contact-empty">--</span>
        )}
        {contact.channel === 'telegram' && (
          <div className="mc-tg-status">
            {telegramActive && <span className="mc-tg-active">Aktivni</span>}
            {!telegramActive && contact.verified && <span className="mc-tg-inactive">Neaktivni</span>}
            {telegramLastInteraction && (
              <span className="mc-tg-last">Posl. interakce: {fmtDate(telegramLastInteraction)}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default async function ClientDetailPage({ params }: Props) {
  const { id } = await params;
  const clientId = parseInt(id, 10);
  if (isNaN(clientId)) notFound();

  const [client, history, girlStats, contacts, girlNotes] = await Promise.all([
    getClientDetail(clientId),
    getClientBookingHistory(clientId),
    getClientGirlStats(clientId),
    getClientContacts(clientId),
    getAllGirlNotesForClient(clientId).catch(() => []),
  ]);

  if (!client) notFound();

  const user = await getCurrentUser();
  const isAdmin = user?.role === 'admin';
  const phone = isAdmin ? client.phoneDecrypted : null;
  const email = isAdmin ? client.emailDecrypted : null;

  if (isAdmin && user) {
    if (phone) auditClientDecrypt(user.id, client.id, 'phone').catch(() => {});
    if (email) auditClientDecrypt(user.id, client.id, 'email').catch(() => {});
  }

  const initial = client.nickname.charAt(0).toUpperCase();
  const trust = TRUST_META[client.trustLevel] ?? TRUST_META.new;
  const trustGradient = TRUST_GRADIENT[client.trustLevel] ?? TRUST_GRADIENT.new;
  const completedBookings = history.filter(h => h.status === 'completed');
  const activeBookings = history.filter(h => h.status === 'confirmed' || h.status === 'pending' || h.status === 'in_progress');
  const favoriteGirl = girlStats.length > 0 ? girlStats[0] : null;

  // Compute "real" trust level from visit data
  const computedLevel = client.totalVisits >= 10 && client.noShowCount === 0 ? 'vip'
    : client.totalVisits >= 5 ? 'regular'
    : client.totalVisits >= 2 ? 'verified'
    : 'new';
  const isOverridden = client.trustLevel !== computedLevel;
  const computedTrust = TRUST_META[computedLevel] ?? TRUST_META.new;

  // Trust score percentage (1-4 → 25-100%)
  const trustPct = (trust.level / 4) * 100;

  // Reliability score (visits vs no-shows)
  const totalAttempts = client.totalVisits + client.noShowCount;
  const noHistory = totalAttempts === 0;
  const reliabilityPct = client.isBanned ? 0 : noHistory ? 100 : Math.round((client.totalVisits / totalAttempts) * 100);

  // Loyalty discount info
  const untilDiscount = visitsUntilNextDiscount(client.totalVisits);
  const discountAmount = client.trustLevel === 'vip' ? 500 : client.trustLevel === 'regular' ? 250 : 0;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />

      {/* Breadcrumb */}
      <div className="mc-bread">
        <a href="/booking/clients" className="mc-bread-link">Klienti</a>
        <span className="mc-bread-sep">/</span>
        <span className="mc-bread-current">{client.nickname}</span>
      </div>

      {/* ─── HERO HEADER ─── */}
      <div className={`mc-hero${client.isBanned ? ' mc-hero-banned' : ''}`}>
        <div className="mc-hero-bg" />
        <div className="mc-hero-content">
          <div className={`mc-avatar${client.isBanned ? ' banned' : ''}`}>
            <span className="mc-avatar-letter">{initial}</span>
            {client.isBanned && <span className="mc-avatar-ban">!</span>}
          </div>
          <div className="mc-hero-info">
            <div className="mc-hero-name-row">
              <h1 className="mc-hero-name">{client.nickname}</h1>
              <span className="mc-hero-badge" style={{ color: client.isBanned ? '#ef4444' : trust.color, background: client.isBanned ? 'rgba(239,68,68,0.15)' : trust.bg, borderColor: client.isBanned ? 'rgba(239,68,68,0.3)' : `${trust.color}33` }}>
                {client.isBanned ? 'Banovany' : trust.label}
              </span>
            </div>
            <div className="mc-hero-meta">
              <span className="mc-hero-code">{client.clientNumber}</span>
              {client.source && <span className="mc-hero-source">{client.source}</span>}
              {favoriteGirl && <span className="mc-hero-fav">{'\u2605'} {favoriteGirl.girlName}</span>}
              <span className={`mc-hero-tg${client.telegramUserId ? (client.telegramActive ? ' active' : ' inactive') : client.deepLinkToken ? ' pending' : ''}`}
                title={client.telegramUserId
                  ? `${client.telegramName ?? 'Telegram'} — ${client.telegramActive ? 'aktivni' : 'neaktivni'}${client.telegramLastInteraction ? `, posl. ${fmtDate(client.telegramLastInteraction)}` : ''}`
                  : client.deepLinkToken
                  ? 'Deep-link odeslan, ceka na propojeni'
                  : 'Telegram nepropojen'
                }>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0h-.056zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.479.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>
                {client.telegramUserId
                  ? (client.telegramActive ? 'TG propojen' : 'TG neaktivni')
                  : client.deepLinkToken
                  ? 'Ceka na propojeni'
                  : 'TG nepropojen'}
              </span>
            </div>
          </div>
          <a href={`/booking/calendar/new?client=${client.id}`} className="mc-hero-cta">
            + Nova rezervace
          </a>
        </div>
      </div>

      {/* ─── STAT CARDS ROW ─── */}
      <div className="mc-stats-row">
        <div className="mc-stat-card">
          <div className="mc-stat-icon" style={{ background: 'rgba(242,125,141,0.12)', color: 'var(--coral)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </div>
          <div className="mc-stat-data">
            <span className="mc-stat-num">{client.totalVisits}</span>
            <span className="mc-stat-label">Navstevy</span>
          </div>
        </div>

        <div className="mc-stat-card">
          <div className="mc-stat-icon" style={{ background: client.noShowCount > 0 ? 'rgba(239,68,68,0.12)' : 'rgba(74,222,128,0.12)', color: client.noShowCount > 0 ? '#ef4444' : '#4ade80' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>
          </div>
          <div className="mc-stat-data">
            <span className="mc-stat-num" style={{ color: client.noShowCount > 0 ? '#ef4444' : '#4ade80' }}>{client.noShowCount}</span>
            <span className="mc-stat-label">No-show</span>
          </div>
        </div>

        <div className="mc-stat-card">
          <div className="mc-stat-icon" style={{ background: 'rgba(167,139,250,0.12)', color: '#a78bfa' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          </div>
          <div className="mc-stat-data">
            <span className="mc-stat-num" style={{ color: '#a78bfa' }}>{client.totalPoints.toLocaleString('cs-CZ')}</span>
            <span className="mc-stat-label">Body</span>
          </div>
        </div>
      </div>

      {/* ─── TRUST & RELIABILITY METERS — WOW ─── */}
      <div className="mc-wow-meters">
        {/* Card 1: Trust Level — Badge + Step Path */}
        <div className="mc-wow-card mc-wow-trust">
          <div className="mc-wow-card-bg" style={{ background: `radial-gradient(ellipse at 50% 0%, ${trust.color}20, transparent 65%)` }} />
          <div className="mc-wow-badge" style={{
            background: trustGradient,
            boxShadow: `0 0 40px -4px ${trust.color}50, 0 8px 24px -8px rgba(0,0,0,0.3)`,
          }}>
            <span className="mc-wow-badge-ring" style={{ borderColor: `${trust.color}30` }} />
            <span className="mc-wow-badge-icon">
              {trust.level === 4 ? '\u2605' : trust.level === 3 ? '\u25C6' : trust.level === 2 ? '\u25CF' : '\u25CB'}
            </span>
            <span className="mc-wow-badge-label">{trust.label}</span>
          </div>
          {isOverridden && (
            <div className="mc-wow-override">
              Admin override &middot; Realny level: <strong style={{ color: computedTrust.color }}>{computedTrust.label}</strong> ({client.totalVisits} navstev)
            </div>
          )}
          <div className="mc-wow-path">
            {(['Novy', 'Overeny', 'Staly', 'VIP'] as const).map((name, i) => {
              const stepColors = ['#a78bfa', '#60a5fa', '#4ade80', '#fbbf24'];
              const isActive = trust.level >= i + 1;
              const isCurrent = trust.level === i + 1;
              const isComputed = computedTrust.level >= i + 1;
              return (
                <div key={name} className="mc-wow-step-wrap">
                  {i > 0 && (
                    <div className={`mc-wow-step-line${isActive ? ' active' : ''}`}
                      style={isActive ? { background: `linear-gradient(90deg, ${stepColors[i - 1]}, ${stepColors[i]})` } : undefined} />
                  )}
                  <div className={`mc-wow-step${isActive ? ' active' : ''}${isCurrent ? ' current' : ''}${isOverridden && isComputed && !isActive ? ' computed' : ''}`}
                    style={isActive ? { borderColor: stepColors[i], boxShadow: isCurrent ? `0 0 16px ${stepColors[i]}50` : 'none' } : isOverridden && isComputed ? { borderColor: `${stepColors[i]}40` } : undefined}>
                    <div className="mc-wow-step-inner" style={isActive ? { background: stepColors[i] } : isOverridden && isComputed ? { background: `${stepColors[i]}40` } : undefined} />
                  </div>
                  <span className={`mc-wow-step-name${isActive ? ' active' : ''}`}>{name}</span>
                </div>
              );
            })}
          </div>
          <div className="mc-wow-desc">{trust.desc}</div>
        </div>

        {/* Card 2: Reliability — Radial Gauge */}
        <div className="mc-wow-card mc-wow-rel">
          <div className="mc-wow-card-bg" style={{ background: `radial-gradient(ellipse at 50% 0%, ${reliabilityPct >= 80 ? '#4ade8010' : reliabilityPct >= 50 ? '#fbbf2410' : '#ef444410'}, transparent 70%)` }} />
          <div className="mc-wow-gauge-wrap">
            <svg viewBox="0 0 120 120" className="mc-wow-gauge">
              <defs>
                <linearGradient id="gauge-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={client.isBanned ? '#ef4444' : reliabilityPct >= 80 ? '#22c55e' : reliabilityPct >= 50 ? '#f59e0b' : '#dc2626'} />
                  <stop offset="100%" stopColor={client.isBanned ? '#ef4444' : reliabilityPct >= 80 ? '#4ade80' : reliabilityPct >= 50 ? '#fbbf24' : '#ef4444'} />
                </linearGradient>
                <filter id="gauge-glow">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                </filter>
              </defs>
              <circle cx="60" cy="60" r="48" fill="none" stroke="rgba(168,156,176,0.08)"
                strokeWidth="8" strokeDasharray="226 75" strokeLinecap="round"
                transform="rotate(135 60 60)" />
              <circle cx="60" cy="60" r="48" fill="none" stroke="url(#gauge-grad)"
                strokeWidth="8"
                strokeDasharray={`${((client.isBanned || noHistory) ? 0 : reliabilityPct) / 100 * 226} 301`}
                strokeLinecap="round"
                transform="rotate(135 60 60)"
                filter="url(#gauge-glow)"
                className="mc-wow-gauge-arc" />
            </svg>
            <div className="mc-wow-gauge-center">
              <span className="mc-wow-gauge-num" style={{
                color: client.isBanned ? '#ef4444' : noHistory ? 'var(--dim)' : reliabilityPct >= 80 ? '#4ade80' : reliabilityPct >= 50 ? '#fbbf24' : '#ef4444'
              }}>
                {client.isBanned ? '!' : noHistory ? '\u2014' : `${reliabilityPct}%`}
              </span>
              <span className="mc-wow-gauge-label">Spolehlivost</span>
            </div>
          </div>
          <div className="mc-wow-gauge-stats">
            {client.isBanned
              ? <span className="mc-wow-banned-tag">BANOVANY</span>
              : noHistory
              ? <span style={{ color: 'var(--dim)' }}>Zatim zadne navstevy</span>
              : <>{client.totalVisits} navstev / {client.noShowCount} no-show{client.firstVisitDate && <> &middot; Od {fmtDate(client.firstVisitDate)}</>}</>
            }
          </div>
        </div>

        {/* Card 3: Trust Score — Power Bar */}
        <div className="mc-wow-card mc-wow-score">
          <div className="mc-wow-card-bg" style={{ background: `radial-gradient(ellipse at 50% 0%, ${client.trustScore >= 80 ? '#4ade8018' : client.trustScore >= 40 ? '#fbbf2418' : '#ef444418'}, transparent 60%)` }} />
          <div className="mc-wow-score-top">
            <span className="mc-wow-score-title">Trust Score</span>
            <div className="mc-wow-score-value">
              <span className="mc-wow-score-num" style={{
                color: client.trustScore >= 80 ? '#4ade80' : client.trustScore >= 40 ? '#fbbf24' : '#ef4444',
                textShadow: `0 0 24px ${client.trustScore >= 80 ? '#4ade8030' : client.trustScore >= 40 ? '#fbbf2430' : '#ef444430'}`,
              }}>{client.trustScore}</span>
              <span className="mc-wow-score-max">/200</span>
            </div>
          </div>
          <div className="mc-wow-bar-wrap">
            <div className="mc-wow-bar-track">
              <div className="mc-wow-bar-fill" style={{
                width: `${Math.min(100, (client.trustScore / 200) * 100)}%`,
                background: client.trustScore >= 80
                  ? 'linear-gradient(90deg, #16a34a, #22c55e, #4ade80)'
                  : client.trustScore >= 40
                  ? 'linear-gradient(90deg, #d97706, #f59e0b, #fbbf24)'
                  : 'linear-gradient(90deg, #b91c1c, #dc2626, #ef4444)',
                boxShadow: `0 0 20px ${client.trustScore >= 80 ? '#4ade8050' : client.trustScore >= 40 ? '#fbbf2450' : '#ef444450'}, 0 2px 8px ${client.trustScore >= 80 ? '#4ade8030' : client.trustScore >= 40 ? '#fbbf2430' : '#ef444430'}`,
              }} />
              <div className="mc-wow-bar-glow" style={{
                left: `${Math.min(100, (client.trustScore / 200) * 100)}%`,
                background: client.trustScore >= 80 ? '#4ade80' : client.trustScore >= 40 ? '#fbbf24' : '#ef4444',
              }} />
              <div className="mc-wow-bar-threshold" title="Hranice blokovani (40)" />
            </div>
            <div className="mc-wow-bar-labels">
              <span style={{ color: '#ef4444' }}>0</span>
              <span style={{ color: 'var(--dim)', left: '20%', position: 'absolute' }}>40</span>
              <span style={{ color: 'var(--dim)' }}>200</span>
            </div>
          </div>
          <div className="mc-wow-score-status" style={{
            color: client.trustScore < 40 ? '#ef4444' : client.trustScore < 80 ? '#fbbf24' : '#4ade80'
          }}>
            <span className="mc-wow-status-dot" style={{
              background: client.trustScore < 40 ? '#ef4444' : client.trustScore < 80 ? '#fbbf24' : '#4ade80',
              boxShadow: `0 0 8px ${client.trustScore < 40 ? '#ef444460' : client.trustScore < 80 ? '#fbbf2460' : '#4ade8060'}`,
            }} />
            {client.trustScore < 40 ? 'BLOKOVAN \u2014 nemuze rezervovat'
              : client.trustScore < 80 ? 'Nizka duveryhodnost'
              : 'Duveryhodny klient'}
          </div>
        </div>
      </div>

      {/* ─── LOYALTY DISCOUNT INFO ─── */}
      {discountAmount > 0 && (
        <div className="mc-loyalty-bar">
          <div className="mc-loyalty-icon">🎁</div>
          <div className="mc-loyalty-info">
            <span className="mc-loyalty-text">
              Loyalty sleva {discountAmount} Kc kazdou 5. navstevu
            </span>
            <span className="mc-loyalty-next">
              {untilDiscount === 0
                ? 'Sleva prave aktivni!'
                : `Dalsi sleva za ${untilDiscount} ${untilDiscount === 1 ? 'navstevu' : untilDiscount < 5 ? 'navstevy' : 'navstev'}`
              }
            </span>
          </div>
          <div className="mc-loyalty-progress">
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} className={`mc-loyalty-dot${(5 - untilDiscount) >= i ? ' filled' : ''}`} />
            ))}
          </div>
        </div>
      )}

      <div className="mc-layout">
        {/* ─── LEFT COLUMN ─── */}
        <div className="mc-left">

          {/* Contacts */}
          <div className="mc-card">
            <div className="mc-card-header">
              <span className="mc-card-title">Kontakty</span>
              <span className="mc-badge">{contacts.length}</span>
            </div>
            <ContactSection clientId={client.id}>
              <div className="mc-contact-list">
                {contacts.length === 0 && !client.phoneEncrypted && !client.telegramId && !client.emailEncrypted && (
                  <div className="mc-empty-small">Zadne kontakty</div>
                )}
                {contacts.length > 0 ? (
                  contacts.map((c) => (
                    <ContactRow key={c.id} contact={c} isAdmin={isAdmin} telegramActive={client.telegramActive} telegramLastInteraction={client.telegramLastInteraction} />
                  ))
                ) : (
                  <>
                    {(phone || client.phoneEncrypted) && (
                      <div className="mc-contact-row">
                        <span className="mc-contact-icon" style={{ background: 'rgba(74,222,128,0.12)', color: '#4ade80' }}>T</span>
                        <div className="mc-contact-content">
                          <span className="mc-contact-label">Telefon</span>
                          {phone ? (
                            <a href={`tel:${phone}`} className="mc-contact-value mc-link-accent">{phone}</a>
                          ) : (
                            <span className="mc-encrypted">sifrovano</span>
                          )}
                        </div>
                      </div>
                    )}
                    {client.telegramId && (
                      <div className="mc-contact-row">
                        <span className="mc-contact-icon" style={{ background: 'rgba(34,158,217,0.12)', color: '#229ED9' }}>TG</span>
                        <div className="mc-contact-content">
                          <span className="mc-contact-label">Telegram</span>
                          <span className="mc-contact-value" style={{ color: '#229ED9' }}>{client.telegramId}</span>
                        </div>
                      </div>
                    )}
                    {(email || client.emailEncrypted) && (
                      <div className="mc-contact-row">
                        <span className="mc-contact-icon" style={{ background: 'rgba(96,165,250,0.12)', color: '#60a5fa' }}>@</span>
                        <div className="mc-contact-content">
                          <span className="mc-contact-label">Email</span>
                          {email ? (
                            <a href={`mailto:${email}`} className="mc-contact-value" style={{ color: '#60a5fa', textDecoration: 'none' }}>{email}</a>
                          ) : (
                            <span className="mc-encrypted">sifrovano</span>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {client.deepLinkToken && (
                  <div className="mc-contact-row">
                    <span className="mc-contact-icon" style={{ background: 'rgba(34,158,217,0.12)', color: '#229ED9' }}>DL</span>
                    <div className="mc-contact-content">
                      <span className="mc-contact-label">Deep-link {client.telegramId ? '(aktivovan)' : ''}</span>
                      <span className="mc-contact-value" style={{ fontSize: '11px', fontFamily: 'ui-monospace, monospace', wordBreak: 'break-all', color: '#229ED9', userSelect: 'all' }}>
                        t.me/studioflow3_bot?start=LG_{client.deepLinkToken}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </ContactSection>
          </div>

          {/* Favorite girls */}
          {girlStats.length > 0 && (
            <div className="mc-card">
              <div className="mc-card-header">
                <span className="mc-card-title">Oblibene divky</span>
              </div>
              <div className="mc-girls-list">
                {girlStats.map((gs, i) => (
                  <div key={gs.girlName} className={`mc-girl-row${i === 0 ? ' mc-girl-fav' : ''}`}>
                    <span className="mc-girl-rank" style={i === 0 ? { background: 'linear-gradient(135deg, var(--coral), #c9536a)', color: '#fff' } : undefined}>{i + 1}</span>
                    <span className="mc-girl-name">{gs.girlName}</span>
                    <span className="mc-girl-count">{gs.visitCount}x</span>
                    {i === 0 && <span className="mc-girl-star">★</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Date info */}
          <div className="mc-card mc-card-meta">
            {client.firstVisitDate && (
              <div className="mc-meta-row">
                <span className="mc-meta-label">Prvni navsteva</span>
                <span className="mc-meta-value">{fmtDate(client.firstVisitDate)}</span>
              </div>
            )}
            {client.lastVisitDate && (
              <div className="mc-meta-row">
                <span className="mc-meta-label">Posledni navsteva</span>
                <span className="mc-meta-value">{fmtDate(client.lastVisitDate)}</span>
              </div>
            )}
            {client.regularSince && (
              <div className="mc-meta-row">
                <span className="mc-meta-label">Staly od</span>
                <span className="mc-meta-value" style={{ color: '#4ade80' }}>{client.regularSince}. navstevy</span>
              </div>
            )}
          </div>
        </div>

        {/* ─── RIGHT COLUMN ─── */}
        <div className="mc-right">

          {/* Duplicates warning */}
          {isAdmin && (
            <ClientDuplicates
              clientId={client.id}
              clientNickname={client.nickname}
              clientNumber={client.clientNumber}
            />
          )}

          {/* Notes */}
          <ClientNotes clientId={client.id} initialNotes={client.notes ?? ''} />

          {/* Girl Notes (admin/manager/operator only) */}
          {girlNotes.length > 0 && (
            <div className="mc-card">
              <div className="mc-card-header">
                <span className="mc-card-title">Poznamky od divek</span>
                <span className="mc-badge" style={{ background: 'rgba(167,139,250,0.15)', color: '#a78bfa' }}>{girlNotes.length}</span>
              </div>
              {girlNotes.map(gn => (
                <div key={gn.girlId} style={{
                  padding: '10px 14px',
                  borderBottom: '1px solid var(--line)',
                  display: 'flex', flexDirection: 'column', gap: '4px',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#a78bfa', fontWeight: 600, fontSize: '13px' }}>{gn.girlName}</span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{fmtDate(gn.updatedAt)}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>{gn.note}</p>
                </div>
              ))}
            </div>
          )}

          {/* Trust / Ban actions */}
          <ClientTrustActions
            clientId={client.id}
            currentTrustLevel={client.trustLevel}
            isBanned={client.isBanned}
            banReason={client.banReason}
          />

          {/* Active bookings highlight */}
          {activeBookings.length > 0 && (
            <div className="mc-card mc-card-active">
              <div className="mc-card-header">
                <span className="mc-card-title">Aktivni rezervace</span>
                <span className="mc-badge mc-badge-active">{activeBookings.length}</span>
              </div>
              {activeBookings.map((h) => {
                const st = STATUS_META[h.status] ?? { label: h.status, color: '#6a5e72', bg: 'rgba(106,94,114,0.10)', icon: '·' };
                return (
                  <a key={h.id} href={`/booking/calendar?view=day&date=${h.date}&detail=${h.id}`} className="mc-active-item">
                    <div className="mc-active-indicator" style={{ background: st.color }} />
                    <div className="mc-active-info">
                      <span className="mc-active-girl">{h.girlName}</span>
                      <span className="mc-active-date">{fmtDate(h.date)} · {h.startTime?.substring(0, 5)}</span>
                    </div>
                    <div className="mc-active-right">
                      <span className="mc-status-pill" style={{ color: st.color, background: st.bg }}>{st.label}</span>
                    </div>
                  </a>
                );
              })}
            </div>
          )}

          {/* Booking history — timeline style */}
          <div className="mc-card">
            <div className="mc-card-header">
              <span className="mc-card-title">Historie rezervaci</span>
              <span className="mc-badge">{history.length}</span>
            </div>

            {history.length === 0 ? (
              <div className="mc-empty">Zatim zadne rezervace.</div>
            ) : (
              <>
                {/* Desktop table */}
                <table className="mc-table">
                  <thead>
                    <tr>
                      <th>Datum</th>
                      <th>Divka</th>
                      <th>Delka</th>
                      <th>Kanal</th>
                      <th>Status</th>
                      <th>Body</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => {
                      const st = STATUS_META[h.status] ?? { label: h.status, color: '#6a5e72', bg: 'rgba(106,94,114,0.10)', icon: '·' };
                      const ch = CHANNEL_LABELS[h.channel] ?? h.channel;
                      return (
                        <tr key={h.id}>
                          <td>
                            <a href={`/booking/calendar?view=day&date=${h.date}&detail=${h.id}`} className="mc-table-link">
                              {fmtDate(h.date)} <span className="mc-table-time">{h.startTime?.substring(0, 5)}</span>
                            </a>
                          </td>
                          <td className="mc-table-girl">{h.girlName}</td>
                          <td>{h.durationMinutes}m</td>
                          <td><span className="mc-channel-tag">{ch}</span></td>
                          <td>
                            <span className="mc-status-pill" style={{ color: st.color, background: st.bg }}>
                              <span className="mc-status-icon">{st.icon}</span> {st.label}
                            </span>
                            {h.status === 'no_show' && (
                              <span style={{ display: 'inline-block', marginLeft: '4px', padding: '1px 5px', fontSize: '10px', fontWeight: 700, background: 'rgba(239,68,68,0.15)', color: '#ef4444', borderRadius: '4px' }}>!</span>
                            )}
                            {(h.status === 'cancelled_client' || h.status === 'cancelled_girl') && h.clientCancelReason && (
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', fontStyle: 'italic' }}>
                                &ldquo;{h.clientCancelReason}&rdquo;
                              </div>
                            )}
                          </td>
                          <td className="mc-table-points">{h.pointsEarned > 0 ? h.pointsEarned.toLocaleString('cs-CZ') : '--'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* Mobile timeline cards */}
                <div className="mc-timeline">
                  {history.map((h) => {
                    const st = STATUS_META[h.status] ?? { label: h.status, color: '#6a5e72', bg: 'rgba(106,94,114,0.10)', icon: '·' };
                    return (
                      <a key={h.id} href={`/booking/calendar?view=day&date=${h.date}&detail=${h.id}`} className="mc-timeline-item">
                        <div className="mc-timeline-dot" style={{ background: st.color }} />
                        <div className="mc-timeline-card">
                          <div className="mc-timeline-top">
                            <span className="mc-timeline-date">{fmtDate(h.date)} {h.startTime?.substring(0, 5)}</span>
                            <span className="mc-status-pill" style={{ color: st.color, background: st.bg }}>
                              {st.label}
                            </span>
                          </div>
                          <div className="mc-timeline-body">
                            <span className="mc-timeline-girl">{h.girlName}</span>
                            <span className="mc-timeline-dur">{h.durationMinutes}m</span>
                            {h.status === 'no_show' && (
                              <span style={{ padding: '1px 5px', fontSize: '10px', fontWeight: 700, background: 'rgba(239,68,68,0.15)', color: '#ef4444', borderRadius: '4px' }}>NO-SHOW</span>
                            )}
                            <span className="mc-timeline-points">{h.pointsEarned > 0 ? `${h.pointsEarned.toLocaleString('cs-CZ')} b.` : ''}</span>
                          </div>
                          {(h.status === 'cancelled_client' || h.status === 'cancelled_girl') && h.clientCancelReason && (
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', fontStyle: 'italic' }}>
                              &ldquo;{h.clientCancelReason}&rdquo;
                            </div>
                          )}
                        </div>
                      </a>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
const STYLES = `
/* ─── Breadcrumb ─── */
.mc-bread {
  margin: -24px -24px 0;
  padding: 10px 20px;
  background: var(--bg-soft);
  border-bottom: 1px solid var(--line);
  display: flex; align-items: center; gap: 8px;
  font-size: 13px;
}
.mc-bread-link { color: var(--muted); text-decoration: none; }
.mc-bread-link:hover { color: var(--coral); }
.mc-bread-sep { color: var(--dim); }
.mc-bread-current { color: var(--text); font-weight: 600; }

/* ─── Hero Header ─── */
.mc-hero {
  position: relative;
  margin: 0 -24px 20px;
  padding: 28px 24px 24px;
  overflow: hidden;
  border-bottom: 1px solid var(--line);
}
.mc-hero-bg {
  position: absolute; inset: 0;
  background: linear-gradient(135deg, rgba(242,125,141,0.08) 0%, rgba(167,139,250,0.06) 50%, rgba(96,165,250,0.04) 100%);
  pointer-events: none;
}
.mc-hero.mc-hero-banned .mc-hero-bg {
  background: linear-gradient(135deg, rgba(239,68,68,0.08) 0%, rgba(185,28,28,0.06) 100%);
}
.mc-hero-content {
  position: relative;
  display: flex; align-items: center; gap: 20px;
  max-width: 1100px; margin: 0 auto;
}
.mc-avatar {
  width: 80px; height: 80px; border-radius: 20px;
  background: linear-gradient(135deg, var(--coral), #c9536a);
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 8px 32px -8px rgba(242,125,141,0.4);
  position: relative;
}
.mc-avatar.banned {
  background: linear-gradient(135deg, #ef4444, #b91c1c);
  box-shadow: 0 8px 32px -8px rgba(239,68,68,0.4);
}
.mc-avatar-letter {
  font-size: 32px; font-weight: 800; color: #fff;
  line-height: 1;
}
.mc-avatar-ban {
  position: absolute; bottom: -3px; right: -3px;
  width: 22px; height: 22px; border-radius: 50%;
  background: #ef4444; border: 2.5px solid var(--bg-soft);
  display: flex; align-items: center; justify-content: center;
  font-size: 11px; font-weight: 800; color: #fff;
}
.mc-hero-info { flex: 1; min-width: 0; }
.mc-hero-name-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.mc-hero-name {
  font-size: 24px; font-weight: 800; color: var(--text);
  margin: 0; line-height: 1.2;
}
.mc-hero-badge {
  display: inline-flex; align-items: center;
  padding: 4px 14px; border-radius: 999px;
  font-size: 10px; font-weight: 700; text-transform: uppercase;
  letter-spacing: 0.08em;
  border: 1px solid;
  backdrop-filter: blur(8px);
}
.mc-hero-meta {
  display: flex; align-items: center; gap: 12px;
  margin-top: 6px; flex-wrap: wrap;
}
.mc-hero-code {
  font-size: 12px; color: var(--dim);
  font-family: ui-monospace, monospace;
  background: rgba(168,156,176,0.08);
  padding: 2px 8px; border-radius: 4px;
}
.mc-hero-source {
  font-size: 11px; color: var(--purple); font-weight: 600;
  background: rgba(167,139,250,0.1);
  padding: 2px 8px; border-radius: 4px;
}
.mc-hero-fav {
  font-size: 11px; color: var(--coral); font-weight: 600;
}
.mc-hero-tg {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 11px; font-weight: 600;
  padding: 2px 10px; border-radius: 4px;
  color: var(--dim);
  background: rgba(168,156,176,0.08);
}
.mc-hero-tg svg { opacity: 0.6; }
.mc-hero-tg.active {
  color: #229ED9;
  background: rgba(34,158,217,0.12);
}
.mc-hero-tg.active svg { opacity: 1; }
.mc-hero-tg.inactive {
  color: #fbbf24;
  background: rgba(251,191,36,0.1);
}
.mc-hero-tg.inactive svg { opacity: 0.8; }
.mc-hero-tg.pending {
  color: #fb923c;
  background: rgba(251,146,60,0.1);
}
.mc-hero-tg.pending svg { opacity: 0.8; }
.mc-hero-cta {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 10px 20px;
  background: linear-gradient(135deg, var(--coral), #c9536a);
  color: #fff; border: none; border-radius: 12px;
  font-size: 13px; font-weight: 700;
  text-decoration: none; white-space: nowrap;
  box-shadow: 0 4px 20px -4px rgba(242,125,141,0.5);
  transition: all 0.2s;
  flex-shrink: 0;
}
.mc-hero-cta:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 28px -4px rgba(242,125,141,0.6);
}

/* ─── Stats Row ─── */
.mc-stats-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  max-width: 1100px;
  margin: 0 auto 20px;
}
.mc-stat-card {
  display: flex; align-items: center; gap: 12px;
  background: var(--bg-elev);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 14px 16px;
  transition: border-color 0.15s;
}
.mc-stat-card:hover { border-color: rgba(242,125,141,0.2); }
.mc-stat-icon {
  width: 40px; height: 40px; border-radius: 12px;
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
}
.mc-stat-data { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.mc-stat-num { font-size: 18px; font-weight: 800; color: var(--text); line-height: 1.2; }
.mc-stat-label { font-size: 10px; color: var(--dim); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600; }

/* ─── WOW Trust/Reliability Meters ─── */
.mc-wow-meters {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  max-width: 1100px;
  margin: 0 auto 20px;
}
.mc-wow-card {
  position: relative;
  background: var(--bg-elev);
  border: 1px solid var(--line);
  border-radius: 18px;
  padding: 22px 20px;
  overflow: hidden;
  transition: transform 0.25s ease, box-shadow 0.25s ease, border-color 0.25s ease;
}
.mc-wow-card:hover {
  transform: translateY(-3px);
  box-shadow: 0 12px 40px -8px rgba(0,0,0,0.25);
  border-color: rgba(168,156,176,0.15);
}
.mc-wow-card-bg {
  position: absolute; inset: 0;
  pointer-events: none; border-radius: 18px;
}

/* Card 1: Trust Level */
.mc-wow-trust { text-align: center; }
.mc-wow-badge {
  display: inline-flex; flex-direction: column;
  align-items: center; gap: 4px;
  padding: 18px 36px; border-radius: 18px;
  margin-bottom: 16px;
  position: relative;
}
.mc-wow-badge-ring {
  position: absolute; inset: -3px;
  border: 2px solid transparent;
  border-radius: 20px;
  pointer-events: none;
}
.mc-wow-badge-icon {
  font-size: 30px; color: #fff;
  text-shadow: 0 2px 12px rgba(0,0,0,0.3), 0 0 20px rgba(255,255,255,0.15);
  line-height: 1;
}
.mc-wow-badge-label {
  font-size: 11px; font-weight: 800; color: #fff;
  text-transform: uppercase; letter-spacing: 0.14em;
  text-shadow: 0 1px 4px rgba(0,0,0,0.2);
}
.mc-wow-override {
  font-size: 10px; color: var(--dim);
  margin-bottom: 10px;
  padding: 4px 10px; border-radius: 6px;
  background: rgba(251,191,36,0.08);
  border: 1px solid rgba(251,191,36,0.15);
  display: inline-block;
}
.mc-wow-path {
  display: flex; align-items: flex-start; justify-content: center;
  gap: 0; margin-bottom: 14px; position: relative;
}
.mc-wow-step-wrap {
  display: flex; flex-direction: column; align-items: center;
  position: relative; width: 64px;
}
.mc-wow-step-line {
  position: absolute; top: 10px; right: 50%; width: 100%;
  height: 2px; background: rgba(168,156,176,0.12);
  z-index: 0; transform: translateX(-50%);
}
.mc-wow-step-line.active { height: 2.5px; }
.mc-wow-step-wrap:first-child .mc-wow-step-line { display: none; }
.mc-wow-step {
  width: 22px; height: 22px; border-radius: 50%;
  border: 2.5px solid rgba(168,156,176,0.18);
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-elev);
  position: relative; z-index: 1;
  transition: all 0.4s ease;
}
.mc-wow-step-inner {
  width: 9px; height: 9px; border-radius: 50%;
  background: rgba(168,156,176,0.12);
  transition: all 0.4s ease;
}
.mc-wow-step.current {
  animation: mc-wow-pulse 2s ease-in-out infinite;
}
.mc-wow-step.computed {
  border-style: dashed;
}
@keyframes mc-wow-pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.2); }
}
.mc-wow-step-name {
  font-size: 9px; color: var(--dim); margin-top: 6px;
  font-weight: 600; letter-spacing: 0.04em;
  transition: color 0.3s;
}
.mc-wow-step-name.active { color: var(--text); font-weight: 700; }
.mc-wow-desc {
  font-size: 11px; color: var(--dim); text-align: center;
}

/* Card 2: Radial Gauge */
.mc-wow-rel { text-align: center; }
.mc-wow-gauge-wrap {
  position: relative;
  width: 130px; height: 130px;
  margin: 0 auto 10px;
}
.mc-wow-gauge { width: 100%; height: 100%; }
.mc-wow-gauge-arc { transition: stroke-dasharray 0.8s ease; }
.mc-wow-gauge-center {
  position: absolute; top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center;
  gap: 1px;
}
.mc-wow-gauge-num {
  font-size: 28px; font-weight: 900; line-height: 1;
  letter-spacing: -0.02em;
}
.mc-wow-gauge-label {
  font-size: 9px; color: var(--dim); text-transform: uppercase;
  letter-spacing: 0.08em; font-weight: 700;
}
.mc-wow-gauge-stats {
  font-size: 11px; color: var(--dim); text-align: center;
}
.mc-wow-banned-tag {
  display: inline-block;
  padding: 3px 12px; border-radius: 6px;
  background: rgba(239,68,68,0.12); color: #ef4444;
  font-size: 10px; font-weight: 800; letter-spacing: 0.08em;
}

/* Card 3: Trust Score Power Bar */
.mc-wow-score-top {
  display: flex; align-items: baseline; justify-content: space-between;
  margin-bottom: 18px;
}
.mc-wow-score-title {
  font-size: 11px; color: var(--dim); text-transform: uppercase;
  letter-spacing: 0.08em; font-weight: 700;
}
.mc-wow-score-value { display: flex; align-items: baseline; gap: 3px; }
.mc-wow-score-num {
  font-size: 38px; font-weight: 900; line-height: 1;
  letter-spacing: -0.03em;
}
.mc-wow-score-max { font-size: 16px; color: var(--dim); font-weight: 600; }
.mc-wow-bar-wrap { margin-bottom: 14px; }
.mc-wow-bar-track {
  position: relative; height: 12px; border-radius: 6px;
  background: rgba(168,156,176,0.06);
  overflow: visible;
}
.mc-wow-bar-fill {
  position: absolute; top: 0; left: 0; height: 100%;
  border-radius: 6px;
  transition: width 0.6s ease;
}
.mc-wow-bar-glow {
  position: absolute; top: -6px;
  width: 24px; height: 24px; border-radius: 50%;
  transform: translateX(-50%);
  opacity: 0.35; filter: blur(10px);
  pointer-events: none;
  transition: left 0.6s ease;
}
.mc-wow-bar-threshold {
  position: absolute; left: 20%; top: -3px; bottom: -3px;
  width: 2px; background: #ef4444; opacity: 0.5;
  border-radius: 1px;
}
.mc-wow-bar-labels {
  display: flex; justify-content: space-between;
  position: relative;
  font-size: 9px; color: var(--dim); margin-top: 4px;
  font-weight: 600;
}
.mc-wow-score-status {
  display: flex; align-items: center; gap: 8px;
  font-size: 12px; font-weight: 800; letter-spacing: 0.03em;
  text-transform: uppercase;
}
.mc-wow-status-dot {
  width: 8px; height: 8px; border-radius: 50%;
  flex-shrink: 0;
  animation: mc-wow-status-blink 2s ease-in-out infinite;
}
@keyframes mc-wow-status-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

/* ─── Two-column layout ─── */
.mc-layout {
  display: grid;
  grid-template-columns: 300px 1fr;
  gap: 20px;
  max-width: 1100px;
  margin: 0 auto;
}

/* ─── Generic card ─── */
.mc-card {
  background: var(--bg-elev);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 16px;
  margin-bottom: 16px;
}
.mc-card-header {
  display: flex; align-items: center; gap: 8px;
  margin-bottom: 12px;
}
.mc-card-title {
  font-size: 11px; color: var(--dim); text-transform: uppercase;
  letter-spacing: 0.08em; font-weight: 700;
}
.mc-badge {
  font-size: 10px; font-weight: 700; color: var(--coral);
  background: rgba(242,125,141,0.12); padding: 2px 8px;
  border-radius: 999px;
}
.mc-badge-active {
  color: #4ade80; background: rgba(74,222,128,0.12);
}

/* ─── Contact ─── */
.mc-contact-list { display: flex; flex-direction: column; gap: 0; }
.mc-contact-row {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid rgba(42,34,48,0.3);
}
.mc-contact-row:last-child { border-bottom: none; }
.mc-contact-icon {
  width: 32px; height: 32px; border-radius: 10px;
  display: flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 800; flex-shrink: 0;
}
.mc-contact-content { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.mc-contact-label { font-size: 10px; color: var(--dim); text-transform: uppercase; letter-spacing: 0.05em; }
.mc-contact-value { font-size: 13px; color: var(--text); font-weight: 500; }
.mc-contact-empty { font-size: 13px; color: var(--dim); }
.mc-link-accent { color: var(--coral) !important; text-decoration: none; font-weight: 600; }
.mc-link-accent:hover { text-decoration: underline; }
.mc-encrypted {
  display: inline-block; font-size: 10px; padding: 2px 8px;
  background: rgba(167,139,250,0.12); color: var(--purple);
  border-radius: 4px; font-weight: 600;
}
.mc-primary-tag {
  display: inline-block; font-size: 8px; padding: 1px 5px;
  background: rgba(74,222,128,0.12); color: #4ade80;
  border-radius: 3px; font-weight: 700; margin-left: 6px;
  letter-spacing: 0.05em; vertical-align: middle;
}
.mc-tg-status {
  display: flex; gap: 8px; align-items: center; margin-top: 2px; flex-wrap: wrap;
}
.mc-tg-active {
  font-size: 10px; color: #4ade80; font-weight: 600;
  display: flex; align-items: center; gap: 3px;
}
.mc-tg-active::before {
  content: ''; width: 6px; height: 6px; border-radius: 50%;
  background: #4ade80; display: inline-block;
}
.mc-tg-inactive { font-size: 10px; color: var(--dim); font-weight: 600; }
.mc-tg-last { font-size: 10px; color: var(--dim); }

/* ─── Girls list ─── */
.mc-girls-list { display: flex; flex-direction: column; gap: 0; }
.mc-girl-row {
  display: flex; align-items: center; gap: 8px;
  padding: 7px 8px; border-radius: 8px;
  transition: background 0.1s;
}
.mc-girl-row:hover { background: rgba(242,125,141,0.04); }
.mc-girl-fav { background: rgba(242,125,141,0.06); }
.mc-girl-rank {
  width: 24px; height: 24px; border-radius: 8px;
  background: rgba(242,125,141,0.1); color: var(--coral);
  display: flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 800; flex-shrink: 0;
}
.mc-girl-name { flex: 1; font-size: 13px; font-weight: 500; color: var(--text); }
.mc-girl-count { font-size: 12px; font-weight: 700; color: var(--muted); font-family: ui-monospace, monospace; }
.mc-girl-star { color: var(--coral); font-size: 14px; }

/* ─── Meta rows ─── */
.mc-card-meta { padding: 12px 16px; }
.mc-meta-row {
  display: flex; justify-content: space-between; align-items: center;
  padding: 6px 0;
  border-bottom: 1px solid rgba(42,34,48,0.2);
}
.mc-meta-row:last-child { border-bottom: none; }
.mc-meta-label { font-size: 11px; color: var(--dim); }
.mc-meta-value { font-size: 12px; font-weight: 600; color: var(--text); }

/* ─── Active bookings highlight ─── */
.mc-card-active {
  border-color: rgba(74,222,128,0.2);
  background: linear-gradient(135deg, var(--bg-elev), rgba(74,222,128,0.02));
}
.mc-active-item {
  display: flex; align-items: center; gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid rgba(42,34,48,0.3);
  text-decoration: none;
  transition: background 0.1s;
  border-radius: 8px;
  padding-left: 4px;
}
.mc-active-item:last-child { border-bottom: none; }
.mc-active-item:hover { background: rgba(242,125,141,0.03); }
.mc-active-indicator {
  width: 4px; height: 32px; border-radius: 2px; flex-shrink: 0;
}
.mc-active-info { flex: 1; min-width: 0; }
.mc-active-girl { font-size: 13px; font-weight: 600; color: var(--coral); display: block; }
.mc-active-date { font-size: 11px; color: var(--dim); }
.mc-active-right { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }

/* ─── Status pill ─── */
.mc-status-pill {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 3px 10px; border-radius: 999px;
  font-size: 10px; font-weight: 700;
  white-space: nowrap;
}
.mc-status-icon { font-size: 9px; }

/* ─── History table (desktop) ─── */
.mc-table { width: 100%; font-size: 12px; border-collapse: collapse; }
.mc-table th {
  text-align: left; padding: 8px 6px; font-size: 10px; color: var(--dim);
  text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700;
  border-bottom: 1px solid var(--line);
}
.mc-table td {
  padding: 10px 6px;
  border-bottom: 1px solid rgba(42,34,48,0.3);
  vertical-align: middle;
}
.mc-table tr:hover { background: rgba(242,125,141,0.02); }
.mc-table-link { color: var(--text); text-decoration: none; font-weight: 500; }
.mc-table-link:hover { color: var(--coral); }
.mc-table-time { color: var(--muted); font-family: ui-monospace, monospace; font-size: 11px; }
.mc-table-girl { font-weight: 600; color: var(--coral); }
.mc-table-points { color: #fbbf24; font-weight: 700; }
.mc-channel-tag {
  display: inline-block; padding: 2px 7px; border-radius: 5px;
  background: rgba(168,156,176,0.08); color: var(--muted);
  font-size: 10px; font-weight: 700; letter-spacing: 0.02em;
}

/* ─── Empty ─── */
.mc-empty {
  padding: 32px 16px; text-align: center;
  color: var(--dim); font-size: 13px;
}
.mc-empty-small {
  padding: 8px 0; font-size: 12px; color: var(--dim);
}

/* ─── Timeline (mobile history) ─── */
.mc-timeline { display: none; }
.mc-timeline-item {
  display: flex; gap: 12px;
  text-decoration: none;
  padding: 4px 0;
  position: relative;
}
.mc-timeline-item::before {
  content: '';
  position: absolute; left: 5px; top: 16px; bottom: -4px;
  width: 1px; background: rgba(42,34,48,0.4);
}
.mc-timeline-item:last-child::before { display: none; }
.mc-timeline-dot {
  width: 11px; height: 11px; border-radius: 50%;
  flex-shrink: 0; margin-top: 4px;
  border: 2px solid var(--bg-elev);
  box-shadow: 0 0 0 1px rgba(42,34,48,0.4);
}
.mc-timeline-card { flex: 1; min-width: 0; padding-bottom: 12px; }
.mc-timeline-top {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 4px;
}
.mc-timeline-date { font-size: 12px; font-weight: 600; color: var(--text); }
.mc-timeline-body {
  display: flex; align-items: center; gap: 10px;
  font-size: 12px; color: var(--muted);
}
.mc-timeline-girl { font-weight: 600; color: var(--coral); }
.mc-timeline-dur { color: var(--dim); }
.mc-timeline-points { margin-left: auto; font-weight: 700; color: #a78bfa; font-size: 11px; }

/* ─── Loyalty bar ─── */
.mc-loyalty-bar {
  display: flex; align-items: center; gap: 14px;
  max-width: 1100px; margin: 0 auto 20px;
  background: linear-gradient(135deg, rgba(74,222,128,0.06), rgba(251,191,36,0.04));
  border: 1px solid rgba(74,222,128,0.2);
  border-radius: 14px; padding: 14px 18px;
}
.mc-loyalty-icon { font-size: 24px; flex-shrink: 0; }
.mc-loyalty-info { flex: 1; min-width: 0; }
.mc-loyalty-text { font-size: 13px; font-weight: 600; color: var(--text); display: block; }
.mc-loyalty-next { font-size: 11px; color: var(--dim); margin-top: 2px; display: block; }
.mc-loyalty-progress { display: flex; gap: 4px; flex-shrink: 0; }
.mc-loyalty-dot {
  width: 10px; height: 10px; border-radius: 50%;
  background: rgba(168,156,176,0.15);
  border: 1.5px solid rgba(168,156,176,0.2);
  transition: all 0.2s;
}
.mc-loyalty-dot.filled {
  background: #4ade80;
  border-color: #22c55e;
  box-shadow: 0 0 6px rgba(74,222,128,0.3);
}

/* ─── Responsive ─── */
@media (max-width: 900px) {
  .mc-hero-content { flex-wrap: wrap; }
  .mc-hero-cta { width: 100%; text-align: center; justify-content: center; }

  .mc-stats-row { grid-template-columns: 1fr 1fr; }
  .mc-wow-meters { grid-template-columns: 1fr 1fr; }

  .mc-layout { grid-template-columns: 1fr; }
  .mc-left { order: 0; }
  .mc-right { order: 1; }
}

@media (max-width: 600px) {
  .mc-hero { padding: 20px 16px; margin: 0 -16px 16px; }
  .mc-avatar { width: 56px; height: 56px; border-radius: 16px; }
  .mc-avatar-letter { font-size: 24px; }
  .mc-hero-name { font-size: 18px; }

  .mc-stats-row { grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
  .mc-wow-meters { grid-template-columns: 1fr; }
  .mc-wow-gauge-wrap { width: 110px; height: 110px; }
  .mc-wow-gauge-num { font-size: 22px; }
  .mc-wow-score-num { font-size: 26px; }
  .mc-wow-badge { padding: 12px 24px; }
  .mc-wow-step-wrap { width: 50px; }
  .mc-stat-card { padding: 10px 12px; }
  .mc-stat-icon { width: 34px; height: 34px; border-radius: 10px; }
  .mc-stat-num { font-size: 15px; }

  .mc-table { display: none; }
  .mc-timeline { display: block; }
}
`;
