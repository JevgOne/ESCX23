import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getHomepageStats, getActiveLocations, getGirlsWithToday } from '@/lib/queries';

interface HeroProps {
  locale: string;
}

/* Pin positions — % of map container */
const PIN_POSITIONS: Record<string, { top: number; left: number }> = {
  'praha-2': { top: 62.7, left: 57.3 },   // Nové Město / Vinohrady
  'praha-3': { top: 36.3, left: 72.7 },   // Žižkov / Kostnické nám.
  'praha-5': { top: 72.7, left: 30.0 },   // Anděl / Plzeňská
};

const SVG_VB = '0 0 800 600';

/* District boundaries — from OpenStreetMap Nominatim, simplified */
const DISTRICT_PATHS: Record<string, string> = {
  'praha-1': 'M 107.9,269.3 L 125.4,272.8 L 133.5,283.3 L 131.1,294.8 L 152.9,295.6 L 153.1,308 L 163.7,301.6 L 175.5,306.1 L 177,318.3 L 187.2,311.1 L 198.8,316.1 L 200.5,328 L 209.8,320.2 L 284.4,313.3 L 289.6,337.5 L 297.4,341.7 L 301.9,375.4 L 319.1,373.1 L 322.8,355.7 L 360.2,345 L 360.8,336.4 L 378.3,337.3 L 372.9,354.6 L 439.6,359 L 456.4,336.9 L 462.8,320.9 L 456.5,316.2 L 490.6,256.3 L 494.1,223.7 L 489.7,225.1 L 482.9,203.4 L 484.5,171.3 L 431.1,169.1 L 342.1,184.9 L 338.1,175.7 L 301.3,194 L 306.5,183.1 L 294.9,170 L 299,159 L 288.3,159.1 L 206.2,182.2 L 141.3,188 L 130.7,225.4 L 132.6,247.8 L 113.1,257.8 L 107.9,269.3 Z',
  'praha-2': 'M 301.9,375.4 L 318.6,481.5 L 333.1,525.8 L 352.7,510.7 L 373.3,522.6 L 376.8,517.6 L 394.5,534.9 L 402,523.5 L 398.6,518.4 L 413.4,513.2 L 407.9,507.6 L 412.6,502.7 L 468.6,486.4 L 485.9,459.3 L 500.6,473.7 L 515.4,475.4 L 548.5,458.9 L 571.3,457.6 L 566.9,439.7 L 527.6,410.9 L 576.1,407.1 L 576.8,398.7 L 571.6,391.3 L 574.5,358.5 L 562.8,327.6 L 549.6,314.3 L 505.7,305.3 L 514.8,271 L 488.7,255.4 L 456.5,316.2 L 462.8,320.9 L 456.4,336.9 L 439.6,359 L 372.9,354.6 L 378.3,337.3 L 360.8,336.4 L 360.2,345 L 322.8,355.7 L 319.1,373.1 L 301.9,375.4 Z',
  'praha-3': 'M 495,258.5 L 514.8,271 L 505.7,305.3 L 549.6,314.3 L 562.8,327.6 L 574.5,358.5 L 575,377.9 L 788,367.9 L 790.8,350.8 L 773.9,348.4 L 773.1,333.9 L 818.6,322.2 L 803.3,307.1 L 819.1,302.7 L 815.1,289.9 L 848.9,277.2 L 858.2,264.1 L 885.6,252.9 L 884.8,247.2 L 969.6,221.6 L 933,198.8 L 918.3,169.6 L 914.4,142.3 L 901,121.2 L 894.3,128.9 L 883.6,122.9 L 793.9,146.5 L 789,134.1 L 725.3,184.2 L 710.9,181.7 L 532.7,231 L 532.6,246.4 L 495,258.5 Z',
  'praha-5': 'M -351.1,399.2 L -342.8,428.8 L -351.1,485.4 L -327.1,515.8 L -310.5,511.7 L -230.4,544.8 L -220.2,566.5 L -223.3,587.4 L -173.7,591.5 L -108,638.2 L -128.3,670.5 L -127.2,699.3 L -117.6,714 L -122.4,731.4 L -105.9,736.8 L -132.7,771 L -120.7,793.2 L -128,798.6 L -124.1,812.5 L -114,812.3 L -109.1,855.5 L -91.7,872.7 L -106.2,891 L -102.8,926.5 L -76.8,929.3 L -50.2,914.3 L -30.9,957.2 L 11.8,915.4 L 66.6,883.1 L 90.9,909.7 L 144.1,905.9 L 169.7,879.8 L 210.1,857.7 L 218.1,862.2 L 280.4,745.9 L 336.8,564.9 L 297.4,341.7 L 289.6,337.5 L 284.4,313.3 L 209.8,320.2 L 146.9,350.6 L 70.5,334.1 L 29.9,351.8 L 8,348.6 L 23.9,334.2 L -95.8,347.5 L -98.1,359.6 L -163.5,375.2 L -219.4,373.1 L -257.3,387.8 L -259.3,377.5 L -351.1,399.2 Z',
};

/* Background districts — no apartments, just fill */
const BG_DISTRICT_PATHS: Record<string, string> = {
  'praha-4': 'M 188.1,993.1 L 238.1,1002.1 L 239.7,1013.6 L 271.5,1021.7 L 425.3,985.6 L 474.9,1002.8 L 512.3,949 L 577.2,1004.3 L 605,1055.3 L 713.4,1017.5 L 703.8,991 L 667.5,965.8 L 699.6,944.6 L 651.5,910.3 L 664.8,889.4 L 661.3,882.5 L 683.9,862.7 L 779.9,875.4 L 743.4,855.7 L 728.2,834.2 L 720.5,799.3 L 723.8,775 L 848.9,750.3 L 858.8,734 L 846,714.2 L 863.8,712.4 L 862.3,731.6 L 872.6,742 L 905.6,718.6 L 918.1,695.7 L 888.9,655.2 L 817.3,643.4 L 838.3,638 L 826.6,612.6 L 806.8,608.9 L 801.9,594 L 743.6,600.7 L 736.7,578.3 L 706.3,580.3 L 705.3,564 L 669,565.2 L 668.3,577.2 L 647.5,583.3 L 615.7,519.6 L 602.1,523.9 L 570.3,509.6 L 485.9,459.3 L 468.6,486.4 L 412.6,502.7 L 407.9,507.6 L 413.4,513.2 L 398.6,518.4 L 394.5,534.9 L 352.7,510.7 L 333.1,525.8 L 333.9,577.6 L 280.4,745.9 L 203,889.6 L 188.1,993.1 Z',
  'praha-6': 'M -1058.7,76.4 L -1043.4,104.8 L -873.9,71.2 L -812,115.8 L -840.4,141.1 L -792.7,149.6 L -792,249.9 L -702.9,244.2 L -689.1,315.6 L -615.8,314.1 L -618.1,346.2 L -596.9,357.7 L -257.3,387.8 L 23.9,334.2 L 163.6,348.2 L 198.8,316.1 L 107.9,269.3 L 132.6,247.8 L 138.9,190.6 L 284.8,163.3 L 273.3,134.7 L 350.3,74.8 L 259.2,36.3 L 278.2,-11 L 181.5,-128.7 L 223.9,-187 L 221.8,-223.1 L 171,-266 L 160.9,-312.7 L 133.7,-273.1 L 161.7,-206.3 L 181.6,-206.9 L 189.1,-154.9 L 124.5,-159.6 L 2.5,-97.8 L -22.5,-21.4 L -61.3,-68.1 L -112.1,-68.1 L -131.9,-48.8 L -113.3,-24.8 L -126.4,9.6 L -281.4,3.5 L -501.5,78.2 L -663,-99.1 L -872.5,-8.6 L -954.1,-19.6 L -967.2,-2.4 L -950.4,29.7 L -1058.7,76.4 Z',
  'praha-7': 'M 257.1,-42.2 L 258,-15.2 L 279,-8.6 L 260.1,17.6 L 266.9,34.7 L 259.2,36.3 L 272.5,58.4 L 302.1,66.4 L 330.6,62.9 L 350.3,74.8 L 300.1,122.9 L 301.9,128.3 L 273.3,134.7 L 284.2,161.9 L 299,159 L 294.9,170 L 306.5,183.1 L 301.3,194 L 338.1,175.7 L 342.1,184.9 L 381.1,174.6 L 476.8,172.2 L 542,160.6 L 636.3,101.8 L 658.2,57.5 L 655.6,26.2 L 627.3,-17.1 L 604.4,-31.4 L 547.8,-37.3 L 548.2,-53.1 L 522,-63.4 L 489.3,-59.9 L 495.2,-28.9 L 440.1,-18.1 L 339.3,-49.3 L 272.7,-37.7 L 257.1,-42.2 Z',
  'praha-10': 'M 515.4,475.4 L 600.8,523.4 L 615.7,519.6 L 647.5,583.3 L 668.3,577.2 L 669,565.2 L 705.3,564 L 706.3,580.3 L 736.7,578.3 L 743.6,600.7 L 801.9,594 L 838.3,638 L 817.3,643.4 L 888.9,655.2 L 918.1,695.7 L 899.4,724.7 L 964.7,715 L 990.5,696.5 L 986.5,674.9 L 1000.3,670.4 L 998.8,648.5 L 1040.7,656.2 L 1058.5,643.6 L 1051.6,541.1 L 1072.9,533.3 L 1087.8,469.9 L 1114.5,469 L 1112.1,396.8 L 1150.3,383.1 L 1173.2,411.9 L 1206.2,400 L 1218.9,411.1 L 1223,386.7 L 1194,377.4 L 1204.1,355.8 L 1231.7,362.9 L 1231.6,330.3 L 1218.4,273.6 L 1174.6,269.8 L 1164.7,243 L 1192.6,233.8 L 1185.4,212.3 L 1079.2,256.3 L 1042.3,232 L 969.5,221.9 L 884.8,247.2 L 815.1,289.9 L 819.1,302.7 L 803.3,307.1 L 818.6,322.2 L 773.1,333.9 L 773.9,348.4 L 790.8,350.8 L 788,367.9 L 571.3,377.9 L 576.1,407.1 L 527.6,410.9 L 566.9,439.7 L 571.3,457.6 L 515.4,475.4 Z',
};

/* Escort labels */
const ESCORT_LABEL: Record<string, string> = {
  cs: 'Escort — celá Praha',
  en: 'Escort — all Prague',
  de: 'Escort — ganz Prag',
  uk: 'Ескорт — вся Прага',
};

/* District labels per locale — proper names stay, "Praha" gets localized */
const DISTRICT_LABELS: Record<string, Record<string, { name: string; sub: string }>> = {
  cs: {
    'p1': { name: 'STARÉ MĚSTO', sub: 'Praha 1' },
    'p2': { name: 'VINOHRADY', sub: 'Praha 2' },
    'p3': { name: 'ŽIŽKOV', sub: 'Praha 3' },
    'p5': { name: 'SMÍCHOV', sub: 'Praha 5' },
    'p4': { name: 'NUSLE', sub: 'Praha 4' },
    'p6': { name: 'DEJVICE', sub: 'Praha 6' },
    'p7': { name: 'HOLEŠOVICE', sub: 'Praha 7' },
    'p10': { name: 'VRŠOVICE', sub: 'Praha 10' },
  },
  en: {
    'p1': { name: 'OLD TOWN', sub: 'Prague 1' },
    'p2': { name: 'ROYAL VINEYARDS', sub: 'Prague 2' },
    'p3': { name: 'ŽIŽKOV', sub: 'Prague 3' },
    'p5': { name: 'SMÍCHOV', sub: 'Prague 5' },
    'p4': { name: 'NUSLE', sub: 'Prague 4' },
    'p6': { name: 'DEJVICE', sub: 'Prague 6' },
    'p7': { name: 'HOLEŠOVICE', sub: 'Prague 7' },
    'p10': { name: 'VRŠOVICE', sub: 'Prague 10' },
  },
  de: {
    'p1': { name: 'ALTSTADT', sub: 'Prag 1' },
    'p2': { name: 'WEINBERGE', sub: 'Prag 2' },
    'p3': { name: 'ŽIŽKOV', sub: 'Prag 3' },
    'p5': { name: 'SMÍCHOV', sub: 'Prag 5' },
    'p4': { name: 'NUSLE', sub: 'Prag 4' },
    'p6': { name: 'DEJVICE', sub: 'Prag 6' },
    'p7': { name: 'HOLEŠOVICE', sub: 'Prag 7' },
    'p10': { name: 'VRŠOVICE', sub: 'Prag 10' },
  },
  uk: {
    'p1': { name: 'СТАРЕ МІСТО', sub: 'Прага 1' },
    'p2': { name: 'ВИНОГРАДИ', sub: 'Прага 2' },
    'p3': { name: 'ЖИЖКОВ', sub: 'Прага 3' },
    'p5': { name: 'СМІХОВ', sub: 'Прага 5' },
    'p4': { name: 'НУСЛЕ', sub: 'Прага 4' },
    'p6': { name: 'ДЕЙВІЦЕ', sub: 'Прага 6' },
    'p7': { name: 'ГОЛЕШОВІЦЕ', sub: 'Прага 7' },
    'p10': { name: 'ВРШОВІЦЕ', sub: 'Прага 10' },
  },
};

/* Vltava river through central Prague */
const VLTAVA_PATH = 'M 254.5,0 L 327.3,54.5 Q 358,80 363.6,109.1 Q 345,140 327.3,163.6 Q 310,180 305.5,196.4 L 290.9,240 Q 298,258 312.7,272.7 Q 338,290 349.1,305.5 Q 358,330 363.6,349.1 Q 355,370 349.1,392.7 Q 325,420 312.7,436.4 Q 295,465 290.9,490.9 L 269.1,545.5 L 290.9,600';

/* No fake streets — real district boundaries + Vltava are enough */

const LOC_LABELS: Record<string, Record<string, string>> = {
  cs: { active: 'Otevřeno', upcoming: 'Brzy' },
  en: { active: 'Open', upcoming: 'Soon' },
  de: { active: 'Geöffnet', upcoming: 'Bald' },
  uk: { active: 'Відкрито', upcoming: 'Скоро' },
};

const PIN_ADDRESS: Record<string, string> = {
  'praha-2': 'Vinohrady',
  'praha-3': 'Kostnické náměstí',
  'praha-5': 'Plzeňská, Anděl',
};

const LOCALE_POBOCKA: Record<string, string> = {
  cs: 'pobocka', en: 'apartment', de: 'standort', uk: 'lokatsiya',
};

const DISTRICT_MATCH: Record<string, string[]> = {
  'praha-2': ['praha 2', 'praha-2', 'vinohrady', 'nové město', 'nove mesto', 'ječná', 'jecna'],
  'praha-3': ['praha 3', 'praha-3', 'žižkov', 'zizkov', 'kostnické'],
  'praha-5': ['praha 5', 'praha-5', 'anděl', 'andel', 'smíchov', 'smichov', 'plzeňská'],
};

export default async function Hero({ locale }: HeroProps) {
  const t = await getTranslations({ locale, namespace: 'homepage.hero' });
  const [stats, locations, allGirls] = await Promise.all([
    getHomepageStats(),
    getActiveLocations(),
    getGirlsWithToday().catch(() => []),
  ]);
  const labels = LOC_LABELS[locale] ?? LOC_LABELS.en;
  const pathPrefix = LOCALE_POBOCKA[locale] ?? 'apartment';

  const girlByLocation: Record<string, number> = {};
  for (const g of allGirls) {
    const loc = (g.location ?? '').toLowerCase();
    for (const [key, terms] of Object.entries(DISTRICT_MATCH)) {
      if (terms.some(t => loc.includes(t))) {
        girlByLocation[key] = (girlByLocation[key] ?? 0) + 1;
        break;
      }
    }
  }

  return (
    <section className="hero hero-split">
      <div className="container hero-split-inner">
        {/* Left — text */}
        <div className="hero-split-text">
          <h1 className="hero-h1">
            {t('h1_main')}<br />
            <span className="accent">{t('h1_accent')}</span>
          </h1>
          <p className="hero-sub">{t('subtitle')}</p>
          <div className="hero-cta-row">
            <Link href="/divky" className="btn btn-pink btn-xl">{t('cta_browse')} →</Link>
            <Link href="/rozvrh" className="btn btn-ghost btn-xl">{t('cta_today')} →</Link>
          </div>
          <div className="hero-stats">
            <div className="hero-stat-item">
              <span className="num">{stats.totalLive}</span>
              {t('stats_girls')}
            </div>
            <div className="hero-stat-divider" />
            <div className="hero-stat-item">
              <span className="num">{stats.workingNow}</span>
              {t('stats_now')}
            </div>
            <div className="hero-stat-divider" />
            <div className="hero-stat-item">
              <span className="num">★ {stats.avgRating}</span>
              {' '}{stats.totalReviews}{' '}{t('stats_reviews')}
            </div>
          </div>
        </div>

        {/* Right — SVG map of central Prague */}
        <div className="hero-map-wrapper">
          <div className="hero-map-container">
            <svg viewBox={SVG_VB} className="hero-map-svg" aria-label="Map of Prague with apartment locations">
              <defs>
                {/* Left edge fades hard (over text), other edges soft */}
                <linearGradient id="fade-left" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="black" />
                  <stop offset="15%" stopColor="white" />
                  <stop offset="85%" stopColor="white" />
                  <stop offset="100%" stopColor="black" />
                </linearGradient>
                <linearGradient id="fade-top" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="black" />
                  <stop offset="10%" stopColor="white" />
                  <stop offset="90%" stopColor="white" />
                  <stop offset="100%" stopColor="black" />
                </linearGradient>
                <mask id="fade-mask">
                  <rect width="800" height="600" fill="url(#fade-left)" />
                  <rect width="800" height="600" fill="url(#fade-top)" style={{ mixBlendMode: 'multiply' } as React.CSSProperties} />
                </mask>
                {/* Glow for highlighted districts */}
                <filter id="district-glow" x="-10%" y="-10%" width="120%" height="120%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                </filter>
                {/* Text shadow for label readability */}
                <filter id="text-shadow" x="-10%" y="-10%" width="120%" height="120%">
                  <feDropShadow dx="0" dy="1" stdDeviation="3" floodColor="rgba(0,0,0,0.9)" />
                </filter>
              </defs>

              <g mask="url(#fade-mask)">
                {/* ── Layer 1: Background districts (no apartments) ── */}
                {Object.entries(BG_DISTRICT_PATHS).map(([key, d]) => (
                  <path key={`bg-${key}`} d={d} fill="rgba(25,22,50,0.5)" stroke="rgba(100,160,255,0.25)" strokeWidth="1" />
                ))}

                {/* ── Layer 2: Main districts ── */}
                {/* Praha 1 — no apartment */}
                <path d={DISTRICT_PATHS['praha-1']} fill="rgba(28,25,55,0.5)" stroke="rgba(100,160,255,0.25)" strokeWidth="1" />
                {/* Praha 5 (Anděl) — seq 0 — amber glow */}
                <path d={DISTRICT_PATHS['praha-5']} fill="rgba(255,167,38,0.04)" stroke="rgba(255,167,38,0.12)" strokeWidth="2" filter="url(#district-glow)" className="hero-map-district-pulse seq-0" />
                <path d={DISTRICT_PATHS['praha-5']} fill="none" stroke="rgba(255,167,38,0.25)" strokeWidth="1" />
                {/* Praha 2 (Nové Město) — seq 1 — coral glow */}
                <path d={DISTRICT_PATHS['praha-2']} fill="rgba(217,69,112,0.06)" stroke="rgba(217,69,112,0.15)" strokeWidth="2" filter="url(#district-glow)" className="hero-map-district-pulse seq-1" />
                <path d={DISTRICT_PATHS['praha-2']} fill="none" stroke="rgba(217,69,112,0.35)" strokeWidth="1" />
                {/* Praha 3 (Žižkov) — seq 2 — coral glow */}
                <path d={DISTRICT_PATHS['praha-3']} fill="rgba(217,69,112,0.06)" stroke="rgba(217,69,112,0.15)" strokeWidth="2" filter="url(#district-glow)" className="hero-map-district-pulse seq-2" />
                <path d={DISTRICT_PATHS['praha-3']} fill="none" stroke="rgba(217,69,112,0.35)" strokeWidth="1" />

                {/* ── Layer 3: Vltava river — prominent ── */}
                <path d={VLTAVA_PATH} fill="none" stroke="rgba(60,120,200,0.1)" strokeWidth="20" strokeLinecap="round" />
                <path d={VLTAVA_PATH} fill="none" stroke="rgba(80,140,220,0.3)" strokeWidth="6" strokeLinecap="round" />
                <path d={VLTAVA_PATH} fill="none" stroke="rgba(120,180,255,0.5)" strokeWidth="2" strokeLinecap="round" />

                {/* ── Layer 5: Escort zone — pulsing ring + animated car ── */}
                <circle cx="400" cy="350" r="340" fill="none" stroke="rgba(217,69,112,0.06)" strokeWidth="20" className="hero-map-escort-ring" />
                <circle cx="400" cy="350" r="340" fill="none" stroke="rgba(217,69,112,0.15)" strokeWidth="1.5" strokeDasharray="12 8" className="hero-map-escort-dash" />

                {/* Escort path for car animation (invisible, used as motion path) */}
                <path id="escort-path" d="M 400 10 A 340 340 0 1 1 399.99 10" fill="none" stroke="none" />

                {/* Animated car driving along the escort circle */}
                <g className="hero-map-escort-car">
                  <animateMotion dur="30s" repeatCount="indefinite" rotate="auto">
                    <mpath xlinkHref="#escort-path" />
                  </animateMotion>
                  <g transform="translate(-16,-16) scale(1.35)">
                    {/* Outer pulse ring */}
                    <circle cx="12" cy="12" r="18" fill="rgba(217,69,112,0.15)" stroke="rgba(217,69,112,0.5)" strokeWidth="1.5" className="hero-map-escort-car-pulse" />
                    {/* Inner glow circle */}
                    <circle cx="12" cy="12" r="12" fill="rgba(217,69,112,0.5)" />
                    {/* Car icon — white for contrast */}
                    <path d="M5 13h1l1.5-4.5C7.8 7.6 8.8 7 10 7h4c1.2 0 2.2.6 2.5 1.5L18 13h1c.6 0 1 .4 1 1v2c0 .6-.4 1-1 1h-1c0 1.1-.9 2-2 2s-2-.9-2-2h-4c0 1.1-.9 2-2 2s-2-.9-2-2H5c-.6 0-1-.4-1-1v-2c0-.6.4-1 1-1zm3.5-1h7l-1.2-3.5c-.1-.3-.5-.5-.8-.5h-3c-.3 0-.7.2-.8.5L8.5 12zM7 15.5c0 .3.2.5.5.5s.5-.2.5-.5-.2-.5-.5-.5-.5.2-.5.5zm9 0c0 .3.2.5.5.5s.5-.2.5-.5-.2-.5-.5-.5-.5.2-.5.5z" fill="white" />
                  </g>
                </g>

                {/* Escort label badge — large and prominent */}
                <g filter="url(#text-shadow)">
                  <rect x="250" y="10" width="300" height="42" rx="21" fill="rgba(217,69,112,0.3)" stroke="rgba(217,69,112,0.6)" strokeWidth="2" />
                  <text x="400" y="38" textAnchor="middle" fill="white" fontSize="18" fontWeight="800" letterSpacing="0.15em" fontFamily="var(--font-body), system-ui, sans-serif" stroke="rgba(10,8,30,0.6)" strokeWidth="4" paintOrder="stroke">{ESCORT_LABEL[locale] ?? ESCORT_LABEL.en}</text>
                </g>

                {/* ── Layer 6: District labels (locale-aware) ── */}
                {(() => {
                  const dl = DISTRICT_LABELS[locale] ?? DISTRICT_LABELS.en;
                  return (
                    <g filter="url(#text-shadow)">
                      {/* Main districts with apartments */}
                      <text x="350" y="230" className="hero-map-district-label" textAnchor="middle" stroke="rgba(10,8,30,0.6)" strokeWidth="4" paintOrder="stroke">{dl.p1.name}</text>
                      <text x="260" y="250" className="hero-map-district-sub" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p1.sub}</text>

                      <text x="480" y="430" className="hero-map-district-label" textAnchor="middle" stroke="rgba(10,8,30,0.6)" strokeWidth="4" paintOrder="stroke">{dl.p2.name}</text>
                      <text x="480" y="448" className="hero-map-district-sub" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p2.sub}</text>

                      <text x="720" y="250" className="hero-map-district-label" textAnchor="middle" stroke="rgba(10,8,30,0.6)" strokeWidth="4" paintOrder="stroke">{dl.p3.name}</text>
                      <text x="720" y="268" className="hero-map-district-sub" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p3.sub}</text>

                      <text x="120" y="480" className="hero-map-district-label" textAnchor="middle" stroke="rgba(10,8,30,0.6)" strokeWidth="4" paintOrder="stroke">{dl.p5.name}</text>
                      <text x="120" y="498" className="hero-map-district-sub" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p5.sub}</text>

                      {/* Background district labels */}
                      <text x="500" y="570" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p4.name}</text>
                      <text x="500" y="585" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.3)" strokeWidth="2" paintOrder="stroke">{dl.p4.sub}</text>

                      <text x="80" y="200" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p6.name}</text>
                      <text x="80" y="215" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.3)" strokeWidth="2" paintOrder="stroke">{dl.p6.sub}</text>

                      <text x="380" y="80" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p7.name}</text>
                      <text x="380" y="95" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.3)" strokeWidth="2" paintOrder="stroke">{dl.p7.sub}</text>

                      <text x="750" y="430" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.4)" strokeWidth="3" paintOrder="stroke">{dl.p10.name}</text>
                      <text x="750" y="445" className="hero-map-district-bg" textAnchor="middle" stroke="rgba(10,8,30,0.3)" strokeWidth="2" paintOrder="stroke">{dl.p10.sub}</text>
                    </g>
                  );
                })()}
              </g>
            </svg>

            {/* HTML pin overlays — dynamic from DB, sequential animation */}
            {(() => {
              /* Preferred order for animation sequence */
              const PREFERRED_ORDER = ['praha-5', 'praha-2', 'praha-3'];
              const pins = PREFERRED_ORDER
                .map(name => locations.find(l => l.name === name))
                .filter((l): l is NonNullable<typeof l> => !!l && !!PIN_POSITIONS[l.name] && l.name !== 'escort');
              return pins.map((loc, idx) => {
                const pos = PIN_POSITIONS[loc.name]!;
                const isNotActive = loc.status !== 'active';
                const statusLabel = isNotActive
                  ? (LOC_LABELS[locale] ?? LOC_LABELS.en).upcoming
                  : (LOC_LABELS[locale] ?? LOC_LABELS.en).active;
                const address = PIN_ADDRESS[loc.name] ?? '';
                const girlCount = girlByLocation[loc.name] ?? 0;
                return (
                  <a
                    key={loc.name}
                    href={`/${locale}/${pathPrefix}/${loc.name}`}
                    className={`hero-map-pin seq-${idx} ${isNotActive ? 'hero-map-pin--upcoming' : ''}`}
                    style={{ top: `${pos.top}%`, left: `${pos.left}%` } as React.CSSProperties}
                  >
                    <span className="hero-map-pin-marker">
                      <span className="hero-map-pin-heart">♥</span>
                    </span>
                    <span className="hero-map-pin-connector" />
                    <span className="hero-map-pin-label">
                      <span className="hero-map-pin-name">{loc.displayName}</span>
                      {address && <span className="hero-map-pin-addr">{address}</span>}
                      <span className={`hero-map-pin-status ${isNotActive ? 'upcoming' : 'open'}`}>{statusLabel}</span>
                      {girlCount > 0 && !isNotActive && (
                        <span className="hero-map-pin-count">{girlCount} ♥</span>
                      )}
                    </span>
                  </a>
                );
              });
            })()}
          </div>
        </div>
      </div>
    </section>
  );
}
