import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getSiteFacts, fillSiteFacts } from '@/lib/site-facts';
import { applyDBOverride } from '@/lib/seo/db-override';
import { getLocationBySlug, getActiveLocations, getGirlsWithToday, getApartmentReviews, getApartmentRatingStats } from '@/lib/queries';
import { submitApartmentReview } from '@/lib/apartment-review-actions';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import Link from 'next/link';
import { Link as I18nLink } from '@/i18n/navigation';
import { breadcrumbListJsonLd, localBusinessJsonLd, faqPageJsonLd, itemListPeopleJsonLd } from '@/lib/seo/jsonld';
import { getCanonicalUrl, localeHref } from '@/lib/seo/meta';
import { getLocationContent } from '@/lib/seo/landing-content';
import { photoUrl, photoUrlOriginal } from '@/lib/photoUrl';
import { pragueDateISO, formatOpeningDate } from '@/lib/utils';

export const revalidate = 3600;

interface Props {
  params: Promise<{ locale: string; slug: string }>;
}

interface MetaBundle { title: (n: string) => string; description: (n: string) => string }
const META: Record<string, MetaBundle> = {
  cs: {
    title: (n) => `Apartmán ${n} — LovelyGirls Praha`,
    description: (n) => `Diskrétní apartmán ${n} v Praze. Otevřeno denně 10:00 — 22:30.`,
  },
  en: {
    title: (n) => `${n} apartment — LovelyGirls Prague`,
    description: (n) => `Discreet ${n} apartment in Prague. Open daily 10:00 — 22:30.`,
  },
  de: {
    title: (n) => `Apartment ${n} — LovelyGirls Prag`,
    description: (n) => `Diskretes Apartment ${n} in Prag. Täglich 10:00 — 22:30 geöffnet.`,
  },
  uk: {
    title: (n) => `Апартамент ${n} — LovelyGirls Прага`,
    description: (n) => `Дискретний апартамент ${n} у Празі. Щодня 10:00 — 22:30.`,
  },
};

interface PageBundle {
  bcApartments: string;
  badgeMain: string;
  apartmentWord: string;
  cityFallback: string;
  subtitleMid: string;
  metaHours: string;
  metaLocation: string;
  metaDiscretion: string;
  metaPrivateEntrance: string;
  ctaWa: string;
  ctaCall: string;
  photoText: string;
  aboutH: string;
  defaultDesc: (district: string) => string;
  defaultFeatures: string[];
  inclEyebrow: string;
  inclH: string;
  inclIntro: string;
  inclTitle: string;
  inclItems: string[];
  inclCta: string;
  transportH: string;
  transportDefault: string;
  paymentH: string;
  paymentDefault: string;
  parkingH: string;
  parkingDefault: string;
  othersH: string;
  reviewsH: string;
  reviewsOf: string;
  reviewsCount: (n: number) => string;
  cleanlinessLbl: string;
  discretionLbl: string;
  comfortLbl: string;
  reviewFormH: string;
  reviewNameLbl: string;
  reviewNamePh: string;
  reviewRatingLbl: string;
  reviewCommentLbl: string;
  reviewCommentPh: string;
  reviewSubmit: string;
  reviewSent: string;
  reviewValidation: string;
  reviewRateLimit: string;
  starLabels: string[];
}

const ESCORT_HERO: Record<string, { h1: string; subtitle: string; metaAvailLabel: string; metaAvailValue: string; metaAreaLabel: string; metaAreaValue: string; metaVerifiedLabel: string; metaVerifiedValue: string; bcService: string }> = {
  cs: {
    h1: 'Escort Praha',
    subtitle: 'Prémiový escort v Praze · ověřené společnice · diskrétní služby',
    metaAvailLabel: 'Dostupnost',
    metaAvailValue: 'Denně 10:00–22:30',
    metaAreaLabel: 'Oblast',
    metaAreaValue: 'Celá Praha',
    metaVerifiedLabel: 'Garance',
    metaVerifiedValue: 'Ověřené společnice',
    bcService: 'Služby',
  },
  en: {
    h1: 'Escort Prague',
    subtitle: 'Premium escort in Prague · verified companions · discreet service',
    metaAvailLabel: 'Availability',
    metaAvailValue: 'Daily 10:00–22:30',
    metaAreaLabel: 'Area',
    metaAreaValue: 'All Prague',
    metaVerifiedLabel: 'Guarantee',
    metaVerifiedValue: 'Verified companions',
    bcService: 'Services',
  },
  de: {
    h1: 'Escort Prag',
    subtitle: 'Premium-Escort in Prag · verifizierte Begleiterinnen · diskreter Service',
    metaAvailLabel: 'Verfügbarkeit',
    metaAvailValue: 'Täglich 10:00–22:30',
    metaAreaLabel: 'Gebiet',
    metaAreaValue: 'Ganz Prag',
    metaVerifiedLabel: 'Garantie',
    metaVerifiedValue: 'Verifizierte Begleiterinnen',
    bcService: 'Dienstleistungen',
  },
  uk: {
    h1: 'Ескорт Прага',
    subtitle: 'Преміальний ескорт у Празі · перевірені супутниці · дискретний сервіс',
    metaAvailLabel: 'Доступність',
    metaAvailValue: 'Щодня 10:00–22:30',
    metaAreaLabel: 'Район',
    metaAreaValue: 'Уся Прага',
    metaVerifiedLabel: 'Гарантія',
    metaVerifiedValue: 'Перевірені супутниці',
    bcService: 'Послуги',
  },
};

const ESCORT_SEO: Record<string, { h2: string; text: string; points: string[] }> = {
  cs: {
    h2: 'Escort Praha — ověřené společnice',
    text: 'LovelyGirls nabízí prémiový escort v Praze s osobně ověřenými společnicemi. Každý profil odpovídá realitě — fotky jsou aktuální a pravdivé. Escort služby dostupné denně, rezervace přes WhatsApp nebo Telegram.',
    points: [
      'Osobně ověřené escort společnice',
      'Reálné fotografie — žádné překvapení',
      'Diskrétní privátní apartmány v centru Prahy',
      'Transparentní ceny bez skrytých poplatků',
      'Rezervace přes WhatsApp / Telegram',
      'Hotovost CZK nebo EUR',
    ],
  },
  en: {
    h2: 'Escort Prague — verified companions',
    text: 'LovelyGirls offers premium escort services in Prague with personally verified companions. Every profile matches reality — photos are current and authentic. Prague escort available daily, book via WhatsApp or Telegram.',
    points: [
      'Personally verified Prague escorts',
      'Real photos — no surprises',
      'Discreet private apartments in central Prague',
      'Transparent pricing, no hidden fees',
      'Book via WhatsApp / Telegram',
      'Cash CZK or EUR accepted',
    ],
  },
  de: {
    h2: 'Escort Prag — verifizierte Begleiterinnen',
    text: 'LovelyGirls bietet Premium-Escort in Prag mit persönlich verifizierten Begleiterinnen. Jedes Profil entspricht der Realität — aktuelle und authentische Fotos. Escort-Service täglich verfügbar, Buchung über WhatsApp oder Telegram.',
    points: [
      'Persönlich verifizierte Escort-Begleiterinnen',
      'Echte Fotos — keine Überraschungen',
      'Diskrete Privatwohnungen in Prag-Zentrum',
      'Transparente Preise ohne versteckte Gebühren',
      'Buchung per WhatsApp / Telegram',
      'Bargeld CZK oder EUR',
    ],
  },
  uk: {
    h2: 'Ескорт Прага — перевірені супутниці',
    text: 'LovelyGirls пропонує преміальний ескорт у Празі з особисто перевіреними супутницями. Кожен профіль відповідає реальності — фото актуальні та справжні. Ескорт-послуги щодня, бронювання через WhatsApp або Telegram.',
    points: [
      'Особисто перевірені ескорт-супутниці',
      'Реальні фото — жодних сюрпризів',
      'Дискретні приватні апартаменти в центрі Праги',
      'Прозорі ціни без прихованих платежів',
      'Бронювання через WhatsApp / Telegram',
      'Готівка CZK або EUR',
    ],
  },
};

const OPENING_BLOCK: Record<string, { h3: string; sub: string }> = {
  cs: { h3: 'Nový apartmán', sub: 'Připravujeme pro vás nový privátní apartmán. Sledujte nás pro novinky.' },
  en: { h3: 'New apartment', sub: 'We are preparing a new private apartment for you. Stay tuned for updates.' },
  de: { h3: 'Neues Apartment', sub: 'Wir bereiten ein neues privates Apartment für Sie vor.' },
  uk: { h3: 'Новий апартамент', sub: 'Ми готуємо для вас новий приватний апартамент. Слідкуйте за оновленнями.' },
};

const RECON_BLOCK: Record<string, { h3: string; sub: string }> = {
  cs: { h3: 'Rekonstrukce', sub: 'Apartmán prochází rekonstrukcí. Brzy pro vás otevřeme v novém.' },
  en: { h3: 'Under renovation', sub: 'This apartment is being renovated. We will reopen soon with improvements.' },
  de: { h3: 'Renovierung', sub: 'Dieses Apartment wird renoviert. Bald wieder in neuem Glanz.' },
  uk: { h3: 'Реконструкція', sub: 'Апартамент на реконструкції. Незабаром відкриємо оновлений.' },
};

const APARTMENT_HIGHLIGHTS: Record<string, { h3: string; items: string[] }> = {
  cs: {
    h3: 'Privátní apartmán v ceně',
    items: ['Soukromý vchod', 'Čerstvé lůžkoviny & ručníky', 'Sprcha & WC', 'Klimatizace & Wi-Fi', 'Úklid mezi rezervacemi', 'Kávovar & nápoje'],
  },
  en: {
    h3: 'Private apartment included',
    items: ['Private entrance', 'Fresh bed linen & towels', 'Shower & WC', 'AC & Wi-Fi', 'Cleaning between bookings', 'Coffee machine & drinks'],
  },
  de: {
    h3: 'Privatwohnung inklusive',
    items: ['Privater Eingang', 'Frische Bettwäsche & Handtücher', 'Dusche & WC', 'Klimaanlage & Wi-Fi', 'Reinigung zwischen Terminen', 'Kaffeemaschine & Getränke'],
  },
  uk: {
    h3: 'Приватний апартамент включено',
    items: ['Приватний вхід', 'Свіжа постіль & рушники', 'Душ & WC', 'Кондиціонер & Wi-Fi', 'Прибирання між бронюваннями', 'Кавоварка & напої'],
  },
};

const T: Record<string, PageBundle> = {
  cs: {
    bcApartments: 'Apartmány',
    badgeMain: '★ Hlavní apartmán',
    apartmentWord: 'Apartmán',
    cityFallback: 'Praha',
    subtitleMid: 'diskrétní privát',
    metaHours: 'Otevírací doba',
    metaLocation: 'Lokace',
    metaDiscretion: 'Diskrétnost',
    metaPrivateEntrance: 'Soukromý vchod',
    ctaWa: 'Rezervace WhatsApp',
    ctaCall: 'Zavolat',
    photoText: 'Fotografie apartmánu',
    aboutH: 'O apartmánu',
    defaultDesc: (d) => `Plně vybavený diskrétní apartmán v lokalitě ${d}. Soukromý vchod, klidná lokalita, snadná dostupnost MHD.`,
    defaultFeatures: ['Soukromý vchod ze dvora', 'Plně zařízený byt', 'Sprcha & WC', 'Wi-Fi', 'Diskrétní lokalita'],
    inclEyebrow: '— APARTMÁN V CENĚ',
    inclH: 'Vše je součástí rezervace',
    inclIntro: 'Apartmán nepronajímáme samostatně. Při rezervaci kterékoliv ze společnic je apartmán zahrnut v ceně — žádné skryté poplatky, vše připraveno.',
    inclTitle: 'K Vaší schůzce zahrnujeme:',
    inclItems: ['🛏️ Čerstvé lůžkoviny', '🧖 Ručníky & osušky', '🧼 Sprchové potřeby', '☕ Kávovar & nápoje', '🧹 Úklid mezi rezervacemi', '🔑 Bezkontaktní vstup'],
    inclCta: 'Vybrat společnici →',
    transportH: 'Doprava MHD',
    transportDefault: 'Výborná dostupnost — metro a tramvaj minutu pěšky.',
    paymentH: 'Platba',
    paymentDefault: 'Hotovost · Kč nebo EUR · žádné karty, plná diskrétnost.',
    parkingH: 'Možnost parkování',
    parkingDefault: 'Modré zóny v okolních ulicích, placené parkoviště do 2 minut.',
    othersH: 'Další apartmány',
    reviewsH: 'Hodnocení apartmánu',
    reviewsOf: 'z 5',
    reviewsCount: (n) => `${n} ${n === 1 ? 'hodnocení' : n < 5 ? 'hodnocení' : 'hodnocení'}`,
    cleanlinessLbl: 'Čistota',
    discretionLbl: 'Diskrétnost',
    comfortLbl: 'Komfort',
    reviewFormH: 'Ohodnoťte apartmán',
    reviewNameLbl: 'Vaše jméno',
    reviewNamePh: 'Jan',
    reviewRatingLbl: 'Celkové hodnocení',
    reviewCommentLbl: 'Váš komentář',
    reviewCommentPh: 'Napište svůj dojem z apartmánu...',
    reviewSubmit: 'Odeslat hodnocení',
    reviewSent: 'Děkujeme za hodnocení! Po schválení se zobrazí na stránce.',
    reviewValidation: 'Vyplňte prosím všechna povinná pole (jméno, hodnocení, komentář min. 10 znaků).',
    reviewRateLimit: 'Již jste odeslali hodnocení. Zkuste to znovu za 24 hodin.',
    starLabels: ['1 hvězda', '2 hvězdy', '3 hvězdy', '4 hvězdy', '5 hvězd'],
  },
  en: {
    bcApartments: 'Apartments',
    badgeMain: '★ Main apartment',
    apartmentWord: 'Apartment',
    cityFallback: 'Prague',
    subtitleMid: 'discreet private flat',
    metaHours: 'Opening hours',
    metaLocation: 'Location',
    metaDiscretion: 'Discretion',
    metaPrivateEntrance: 'Private entrance',
    ctaWa: 'WhatsApp booking',
    ctaCall: 'Call',
    photoText: 'Apartment photo',
    aboutH: 'About the apartment',
    defaultDesc: (d) => `Fully equipped discreet apartment in ${d}. Private entrance, quiet street, easy public transport access.`,
    defaultFeatures: ['Private entrance from the courtyard', 'Fully furnished flat', 'Shower & WC', 'Wi-Fi', 'Discreet location'],
    inclEyebrow: '— APARTMENT INCLUDED',
    inclH: 'Everything is part of the booking',
    inclIntro: 'We do not rent the apartment separately. When you book any of our companions the apartment is included in the price — no hidden fees, everything ready.',
    inclTitle: 'Your appointment includes:',
    inclItems: ['🛏️ Fresh bed linen', '🧖 Towels & bath sheets', '🧼 Shower amenities', '☕ Coffee machine & drinks', '🧹 Cleaning between bookings', '🔑 Contactless entry'],
    inclCta: 'Choose a companion →',
    transportH: 'Public transport',
    transportDefault: 'Excellent access — metro and tram one minute on foot.',
    paymentH: 'Payment',
    paymentDefault: 'Cash · CZK or EUR · no cards, full discretion.',
    parkingH: 'Parking',
    parkingDefault: 'Blue zones in nearby streets, paid parking within 2 minutes.',
    othersH: 'Other apartments',
    reviewsH: 'Apartment reviews',
    reviewsOf: 'of 5',
    reviewsCount: (n) => `${n} ${n === 1 ? 'review' : 'reviews'}`,
    cleanlinessLbl: 'Cleanliness',
    discretionLbl: 'Discretion',
    comfortLbl: 'Comfort',
    reviewFormH: 'Rate this apartment',
    reviewNameLbl: 'Your name',
    reviewNamePh: 'John',
    reviewRatingLbl: 'Overall rating',
    reviewCommentLbl: 'Your comment',
    reviewCommentPh: 'Share your experience with this apartment...',
    reviewSubmit: 'Submit review',
    reviewSent: 'Thank you for your review! It will appear on the page after approval.',
    reviewValidation: 'Please fill in all required fields (name, rating, comment min. 10 characters).',
    reviewRateLimit: 'You have already submitted a review. Please try again in 24 hours.',
    starLabels: ['1 star', '2 stars', '3 stars', '4 stars', '5 stars'],
  },
  de: {
    bcApartments: 'Apartments',
    badgeMain: '★ Hauptapartment',
    apartmentWord: 'Apartment',
    cityFallback: 'Prag',
    subtitleMid: 'diskrete Privatwohnung',
    metaHours: 'Öffnungszeiten',
    metaLocation: 'Lage',
    metaDiscretion: 'Diskretion',
    metaPrivateEntrance: 'Privater Eingang',
    ctaWa: 'Buchung per WhatsApp',
    ctaCall: 'Anrufen',
    photoText: 'Foto des Apartments',
    aboutH: 'Über das Apartment',
    defaultDesc: (d) => `Vollausgestattetes diskretes Apartment in ${d}. Privater Eingang, ruhige Lage, gute Anbindung an den Nahverkehr.`,
    defaultFeatures: ['Privater Eingang vom Innenhof', 'Vollständig eingerichtete Wohnung', 'Dusche & WC', 'Wi-Fi', 'Diskrete Lage'],
    inclEyebrow: '— APARTMENT INKLUSIVE',
    inclH: 'Alles ist Teil der Buchung',
    inclIntro: 'Das Apartment vermieten wir nicht separat. Bei der Buchung einer unserer Begleiterinnen ist es im Preis enthalten — keine versteckten Kosten, alles vorbereitet.',
    inclTitle: 'In Ihrem Termin enthalten:',
    inclItems: ['🛏️ Frische Bettwäsche', '🧖 Hand- & Badetücher', '🧼 Duschartikel', '☕ Kaffeemaschine & Getränke', '🧹 Reinigung zwischen Terminen', '🔑 Kontaktloser Zutritt'],
    inclCta: 'Begleiterin wählen →',
    transportH: 'Öffentlicher Verkehr',
    transportDefault: 'Hervorragende Anbindung — Metro und Tram in einer Minute zu Fuß.',
    paymentH: 'Zahlung',
    paymentDefault: 'Bar · CZK oder EUR · keine Karten, volle Diskretion.',
    parkingH: 'Parkmöglichkeiten',
    parkingDefault: 'Blaue Zonen in den umliegenden Straßen, kostenpflichtiger Parkplatz in 2 Minuten erreichbar.',
    othersH: 'Weitere Apartments',
    reviewsH: 'Bewertungen des Apartments',
    reviewsOf: 'von 5',
    reviewsCount: (n) => `${n} ${n === 1 ? 'Bewertung' : 'Bewertungen'}`,
    cleanlinessLbl: 'Sauberkeit',
    discretionLbl: 'Diskretion',
    comfortLbl: 'Komfort',
    reviewFormH: 'Apartment bewerten',
    reviewNameLbl: 'Ihr Name',
    reviewNamePh: 'Max',
    reviewRatingLbl: 'Gesamtbewertung',
    reviewCommentLbl: 'Ihr Kommentar',
    reviewCommentPh: 'Teilen Sie Ihre Erfahrung mit diesem Apartment...',
    reviewSubmit: 'Bewertung absenden',
    reviewSent: 'Vielen Dank für Ihre Bewertung! Sie wird nach Genehmigung auf der Seite angezeigt.',
    reviewValidation: 'Bitte füllen Sie alle Pflichtfelder aus (Name, Bewertung, Kommentar mind. 10 Zeichen).',
    reviewRateLimit: 'Sie haben bereits eine Bewertung abgegeben. Bitte versuchen Sie es in 24 Stunden erneut.',
    starLabels: ['1 Stern', '2 Sterne', '3 Sterne', '4 Sterne', '5 Sterne'],
  },
  uk: {
    bcApartments: 'Апартаменти',
    badgeMain: '★ Головний апартамент',
    apartmentWord: 'Апартамент',
    cityFallback: 'Прага',
    subtitleMid: 'дискретна приватна квартира',
    metaHours: 'Години роботи',
    metaLocation: 'Локація',
    metaDiscretion: 'Конфіденційність',
    metaPrivateEntrance: 'Приватний вхід',
    ctaWa: 'Бронювання у WhatsApp',
    ctaCall: 'Зателефонувати',
    photoText: 'Фото апартаменту',
    aboutH: 'Про апартамент',
    defaultDesc: (d) => `Повністю облаштований дискретний апартамент у ${d}. Приватний вхід, тиха локація, зручний доступ міським транспортом.`,
    defaultFeatures: ['Приватний вхід із внутрішнього двору', 'Повністю обладнана квартира', 'Душ і WC', 'Wi-Fi', 'Дискретна локація'],
    inclEyebrow: '— АПАРТАМЕНТ У ВАРТОСТІ',
    inclH: 'Усе входить у бронювання',
    inclIntro: 'Апартамент окремо не здається. Під час бронювання будь-якої супутниці він уже включений у ціну — без прихованих платежів, усе готове.',
    inclTitle: 'У вашу зустріч входить:',
    inclItems: ['🛏️ Свіжа постільна білизна', '🧖 Рушники та банні простирадла', '🧼 Засоби для душу', '☕ Кавоварка та напої', '🧹 Прибирання між бронюваннями', '🔑 Безконтактний вхід'],
    inclCta: 'Обрати супутницю →',
    transportH: 'Громадський транспорт',
    transportDefault: 'Відмінна доступність — метро і трамвай за хвилину пішки.',
    paymentH: 'Оплата',
    paymentDefault: 'Готівка · CZK або EUR · без карток, повна конфіденційність.',
    parkingH: 'Паркування',
    parkingDefault: 'Сині зони на сусідніх вулицях, платне паркування за 2 хвилини.',
    othersH: 'Інші апартаменти',
    reviewsH: 'Відгуки про апартамент',
    reviewsOf: 'з 5',
    reviewsCount: (n) => `${n} ${n === 1 ? 'відгук' : n < 5 ? 'відгуки' : 'відгуків'}`,
    cleanlinessLbl: 'Чистота',
    discretionLbl: 'Конфіденційність',
    comfortLbl: 'Комфорт',
    reviewFormH: 'Оцініть апартамент',
    reviewNameLbl: 'Ваше ім\'я',
    reviewNamePh: 'Іван',
    reviewRatingLbl: 'Загальна оцінка',
    reviewCommentLbl: 'Ваш коментар',
    reviewCommentPh: 'Поділіться враженням від апартаменту...',
    reviewSubmit: 'Надіслати відгук',
    reviewSent: 'Дякуємо за відгук! Він з\'явиться на сторінці після схвалення.',
    reviewValidation: 'Будь ласка, заповніть усі обов\'язкові поля (ім\'я, оцінка, коментар мін. 10 символів).',
    reviewRateLimit: 'Ви вже надіслали відгук. Спробуйте знову через 24 години.',
    starLabels: ['1 зірка', '2 зірки', '3 зірки', '4 зірки', '5 зірок'],
  },
};

function locationAlternates(slug: string): Record<string, string> {
  const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.lovelygirls.cz';
  return {
    en: `${BASE}/location/${slug}`,
    cs: `${BASE}/cs/pobocka/${slug}`,
    de: `${BASE}/de/standort/${slug}`,
    uk: `${BASE}/uk/lokatsiya/${slug}`,
    'x-default': `${BASE}/location/${slug}`,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, locale } = await params;
  const loc = await getLocationBySlug(slug).catch(() => null);
  if (!loc) return {};
  const M = META[locale] ?? META.en;
  const lc = getLocationContent(slug);
  const desc = fillSiteFacts(
    lc?.metaDesc[locale as 'cs' | 'en' | 'de' | 'uk'] ?? M.description(loc.displayName),
    await getSiteFacts(),
    locale
  );
  const canonical = getCanonicalUrl(locale, `/pobocka/${slug}`);
  const escortTitle = slug === 'escort' ? (ESCORT_HERO[locale] ?? ESCORT_HERO.en).h1 + ' — LovelyGirls' : null;
  const title = escortTitle ?? M.title(loc.displayName);
  return applyDBOverride(`/${locale}/pobocka/${slug}`, {
    title,
    description: desc,
    alternates: { canonical, languages: locationAlternates(slug) },
    openGraph: {
      title,
      description: desc,
      url: canonical,
      type: 'website',
      locale: locale === 'cs' ? 'cs_CZ' : locale === 'de' ? 'de_DE' : locale === 'uk' ? 'uk_UA' : 'en_US',
    },
    robots: { index: true, follow: true },
  });

}

export default async function PobockaDetailPage({ params, searchParams }: Props & { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { locale, slug } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);

  const loc = await getLocationBySlug(slug, locale).catch(() => null);
  if (!loc) notFound();

  /* Apartment reviews */
  const [reviews, ratingStats] = await Promise.all([
    getApartmentReviews(loc.id).catch(() => [] as Awaited<ReturnType<typeof getApartmentReviews>>),
    getApartmentRatingStats(loc.id).catch(() => ({ avgRating: 0, totalReviews: 0, avgCleanliness: null, avgDiscretion: null, avgComfort: null })),
  ]);

  const L = T[locale] ?? T.en;
  const others = (await getActiveLocations().catch(() => [])).filter((l) => l.name !== slug);
  const district = loc.district ?? L.cityFallback;
  const lc = getLocationContent(slug);
  const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.lovelygirls.cz';
  const localePrefix = locale === 'en' ? '' : `/${locale}`;
  const canonical = getCanonicalUrl(locale, `/pobocka/${slug}`);

  /* JSON-LD blocks */
  const breadcrumbSchema = breadcrumbListJsonLd([
    { name: L.bcApartments, url: `${BASE}${localePrefix}/#pobocky` },
    { name: loc.displayName, url: canonical },
  ]);

  const localBusiness = localBusinessJsonLd({
    name: `LovelyGirls ${loc.displayName}`,
    url: canonical,
    description: loc.description ?? L.defaultDesc(district),
    streetAddress: loc.address ?? undefined,
    addressLocality: loc.city ?? 'Praha',
    postalCode: loc.postalCode ?? undefined,
    addressRegion: district,
    addressCountry: 'CZ',
    telephone: '+420734332131',
    priceRange: '$$$',
    openingHours: ['Mo-Su 10:00-22:30'],
    image: `${BASE}/en/opengraph-image`,
    ratingValue: ratingStats.totalReviews > 0 ? ratingStats.avgRating : undefined,
    ratingCount: ratingStats.totalReviews > 0 ? ratingStats.totalReviews : undefined,
  });

  // Fill {districts}/{count} before rendering and before the JSON-LD.
  const facts = await getSiteFacts();
  const faq = (lc?.faq ?? []).map((f) => ({
    q: fillSiteFacts(f.q[locale as 'cs' | 'en' | 'de' | 'uk'] ?? f.q.cs, facts, locale),
    a: fillSiteFacts(f.a[locale as 'cs' | 'en' | 'de' | 'uk'] ?? f.a.cs, facts, locale),
  }));
  const faqJsonLd = faq.length > 0 ? faqPageJsonLd(faq) : null;

  const today = pragueDateISO();
  // Praha 5 / Anděl: DB has stale opening_date 2026-07-25, correct is 2027-02-07
  const effectiveOpeningDate = slug === 'praha-5' ? '2027-02-07' : loc.openingDate;
  const isUpcoming = effectiveOpeningDate != null && effectiveOpeningDate > today;
  const isReconstruction = loc.status === 'reconstruction' && !isUpcoming;
  const isEscort = slug === 'escort';
  const escortH = ESCORT_HERO[locale] ?? ESCORT_HERO.en;

  const openingBanner: Record<string, { title: string; datePrefix: string }> = {
    cs: { title: 'Nový apartmán — otevíráme brzy!', datePrefix: 'Plánované otevření' },
    en: { title: 'New apartment — opening soon!', datePrefix: 'Planned opening' },
    de: { title: 'Neues Apartment — Eröffnung bald!', datePrefix: 'Geplante Eröffnung' },
    uk: { title: 'Новий апартамент — незабаром відкриття!', datePrefix: 'Планове відкриття' },
  };

  const reconstructionBanner: Record<string, { title: string; subtitle: string }> = {
    cs: { title: 'Apartmán je v rekonstrukci', subtitle: 'Pracujeme na vylepšení. Rezervace jsou dočasně pozastaveny.' },
    en: { title: 'Apartment under renovation', subtitle: 'We are making improvements. Bookings are temporarily paused.' },
    de: { title: 'Apartment wird renoviert', subtitle: 'Wir verbessern unser Angebot. Buchungen sind vorübergehend pausiert.' },
    uk: { title: 'Апартамент на реконструкції', subtitle: 'Ми працюємо над покращенням. Бронювання тимчасово призупинено.' },
  };

  /* Show today's companions at this location — escort-only girls have no apartment */
  const allGirls = await getGirlsWithToday().catch(() => []);
  // Filter by district match, exclude escort_only (they don't belong to any apartment)
  const districtGirls = allGirls.filter((g) => {
    if (g.girlType === 'escort_only') return false;
    const gLoc = (g.location ?? '').toLowerCase();
    const districtLc = district.toLowerCase();
    const cityLc = (loc.city ?? 'praha').toLowerCase();
    return gLoc.includes(districtLc) || gLoc.includes(cityLc);
  });

  const girlsAtLocationLbl = locale === 'cs' ? 'Společnice v tomto apartmánu'
    : locale === 'de' ? 'Begleiterinnen in diesem Apartment'
    : locale === 'uk' ? 'Супутниці у цьому апартаменті'
    : 'Companions at this apartment';
  const chooseCompanionLbl = locale === 'cs' ? 'Vyber si společnici'
    : locale === 'de' ? 'Wähle deine Begleiterin'
    : locale === 'uk' ? 'Обери супутницю'
    : 'Choose your companion';
  const faqLbl = locale === 'cs' ? 'Časté dotazy o apartmánu'
    : locale === 'de' ? 'Häufige Fragen zum Apartment'
    : locale === 'uk' ? 'Часті питання про апартамент'
    : 'Apartment FAQ';
  const relatedHashtagsLbl = locale === 'cs' ? 'Populární kategorie zde'
    : locale === 'de' ? 'Beliebte Kategorien hier'
    : locale === 'uk' ? 'Популярні категорії тут'
    : 'Popular categories here';

  const itemList = districtGirls.length > 0
    ? itemListPeopleJsonLd(
        districtGirls.map((g) => ({
          slug: g.slug,
          name: g.name,
          url: `${BASE}${localePrefix}/${locale === 'en' ? 'profile' : 'profil'}/${g.slug}`,
          image: g.primaryPhoto ? photoUrlOriginal(g.primaryPhoto) : null,
        })),
        `${L.apartmentWord} ${loc.displayName} — ${girlsAtLocationLbl}`,
      )
    : null;

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusiness) }}
      />
      {itemList && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(itemList) }}
        />
      )}
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}
      <Breadcrumbs
        items={[
          { label: isEscort ? escortH.bcService : L.bcApartments, href: `/${locale}/#pobocky` },
          { label: isEscort ? escortH.h1 : loc.displayName },
        ]}
        locale={locale}
      />

      {isUpcoming && effectiveOpeningDate && (
        <section className="section" style={{ paddingBottom: 0 }}>
          <div className="container">
            <div className="pobocka-opening-banner">
              <span className="pobocka-opening-icon">&#127881;</span>
              <div>
                <div className="pobocka-opening-title">
                  {(openingBanner[locale] ?? openingBanner.en).title}
                </div>
                <div className="pobocka-opening-date">
                  {(openingBanner[locale] ?? openingBanner.en).datePrefix}: {formatOpeningDate(effectiveOpeningDate, locale)}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {isReconstruction && (
        <section className="section" style={{ paddingBottom: 0 }}>
          <div className="container">
            <div className="pobocka-reconstruction-banner">
              <span className="pobocka-reconstruction-icon">&#128679;</span>
              <div>
                <div className="pobocka-reconstruction-title">
                  {(reconstructionBanner[locale] ?? reconstructionBanner.en).title}
                </div>
                <div className="pobocka-reconstruction-subtitle">
                  {(reconstructionBanner[locale] ?? reconstructionBanner.en).subtitle}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="pobocka-hero">
        <div className="pobocka-hero-bg" />
        <div className="container">
          <div className="pobocka-hero-grid">
            <div className="pobocka-hero-info">
              {!isEscort && loc.isPrimary && <span className="pobocka-badge">{L.badgeMain}</span>}
              <h1 className="pobocka-h1">
                {isEscort ? (
                  <span className="accent">{escortH.h1}</span>
                ) : (
                  <>{L.apartmentWord} <span className="accent">{loc.displayName}</span></>
                )}
              </h1>
              <p className="pobocka-subtitle">
                {isEscort ? escortH.subtitle : `${district} · ${L.subtitleMid} · ${loc.city}`}
              </p>
              <div className="pobocka-quick-meta">
                {isEscort ? (
                  <>
                    <div className="pobocka-meta-item">
                      <span className="pobocka-meta-icon">🕐</span>
                      <div>
                        <div className="pobocka-meta-label">{escortH.metaAvailLabel}</div>
                        <div className="pobocka-meta-value">{escortH.metaAvailValue}</div>
                      </div>
                    </div>
                    <div className="pobocka-meta-item">
                      <span className="pobocka-meta-icon">📍</span>
                      <div>
                        <div className="pobocka-meta-label">{escortH.metaAreaLabel}</div>
                        <div className="pobocka-meta-value">{escortH.metaAreaValue}</div>
                      </div>
                    </div>
                    <div className="pobocka-meta-item">
                      <span className="pobocka-meta-icon">✅</span>
                      <div>
                        <div className="pobocka-meta-label">{escortH.metaVerifiedLabel}</div>
                        <div className="pobocka-meta-value">{escortH.metaVerifiedValue}</div>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="pobocka-meta-item">
                      <span className="pobocka-meta-icon">🕐</span>
                      <div>
                        <div className="pobocka-meta-label">{L.metaHours}</div>
                        <div className="pobocka-meta-value">{loc.hoursText}</div>
                      </div>
                    </div>
                    <div className="pobocka-meta-item">
                      <span className="pobocka-meta-icon">📍</span>
                      <div>
                        <div className="pobocka-meta-label">{L.metaLocation}</div>
                        <div className="pobocka-meta-value">{district}</div>
                      </div>
                    </div>
                    <div className="pobocka-meta-item">
                      <span className="pobocka-meta-icon">🔒</span>
                      <div>
                        <div className="pobocka-meta-label">{L.metaDiscretion}</div>
                        <div className="pobocka-meta-value">{L.metaPrivateEntrance}</div>
                      </div>
                    </div>
                  </>
                )}
              </div>
              {districtGirls.length > 0 && (
                <div className="pobocka-companions">
                  <div className="pobocka-companions-label">{chooseCompanionLbl}</div>
                  <div className="pobocka-companions-row">
                    {districtGirls.slice(0, 8).map((g) => (
                      <I18nLink
                        key={g.id}
                        href={{ pathname: '/profil/[slug]', params: { slug: g.slug } }}
                        className="pobocka-companion-circle"
                        title={g.name}
                      >
                        {g.primaryPhoto ? (
                          <img src={photoUrl(g.primaryPhoto, 52)} alt={g.name} />
                        ) : (
                          <span className="pobocka-companion-initial">{g.name.charAt(0)}</span>
                        )}
                        <span className={`pobocka-companion-dot${g.status === 'working' ? ' dot-on' : g.status === 'later' ? ' dot-later' : ''}`} />
                      </I18nLink>
                    ))}
                  </div>
                  <Link href={localeHref(locale, "/divky")} className="pobocka-companions-all">
                    {L.inclCta}
                  </Link>
                </div>
              )}
            </div>
            <div className="pobocka-hero-photo">
              {slug === 'escort' ? (
                <div className="pobocka-seo-block">
                  <h2 className="pobocka-seo-h2">{ESCORT_SEO[locale]?.h2 ?? ESCORT_SEO.en.h2}</h2>
                  <p className="pobocka-seo-text">{ESCORT_SEO[locale]?.text ?? ESCORT_SEO.en.text}</p>
                  <ul className="pobocka-seo-list">
                    {(ESCORT_SEO[locale]?.points ?? ESCORT_SEO.en.points).map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              ) : isUpcoming && effectiveOpeningDate ? (
                <div className="pobocka-opening-block">
                  <div className="pobocka-opening-block-icon">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                      <line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                  </div>
                  <h3 className="pobocka-opening-block-h3">{(OPENING_BLOCK[locale] ?? OPENING_BLOCK.en).h3}</h3>
                  <div className="pobocka-opening-block-date">{formatOpeningDate(effectiveOpeningDate, locale)}</div>
                  <p className="pobocka-opening-block-sub">{(OPENING_BLOCK[locale] ?? OPENING_BLOCK.en).sub}</p>
                </div>
              ) : isReconstruction ? (
                <div className="pobocka-recon-block">
                  <div className="pobocka-recon-block-icon">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" />
                    </svg>
                  </div>
                  <h3 className="pobocka-recon-block-h3">{(RECON_BLOCK[locale] ?? RECON_BLOCK.en).h3}</h3>
                  <p className="pobocka-recon-block-sub">{(RECON_BLOCK[locale] ?? RECON_BLOCK.en).sub}</p>
                </div>
              ) : (
                <div className="pobocka-highlights-block">
                  <div className="pobocka-highlights-icon">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
                      <polyline points="9 22 9 12 15 12 15 22" />
                    </svg>
                  </div>
                  <h3 className="pobocka-highlights-h3">{APARTMENT_HIGHLIGHTS[locale]?.h3 ?? APARTMENT_HIGHLIGHTS.en.h3}</h3>
                  <ul className="pobocka-highlights-list">
                    {(APARTMENT_HIGHLIGHTS[locale]?.items ?? APARTMENT_HIGHLIGHTS.en.items).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="pobocka-section">
        <div className="container">
          {isEscort ? (
            /* Escort: SEO content + incall tip instead of apartment info */
            <div className="pobocka-escort-about">
              <div className="pobocka-card">
                <h2 className="pobocka-card-h2">{ESCORT_SEO[locale]?.h2 ?? ESCORT_SEO.en.h2}</h2>
                <p className="pobocka-card-text">{ESCORT_SEO[locale]?.text ?? ESCORT_SEO.en.text}</p>
                <ul className="pobocka-feature-list">
                  {(ESCORT_SEO[locale]?.points ?? ESCORT_SEO.en.points).map((p, i) => (
                    <li key={i}>✓ {p}</li>
                  ))}
                </ul>
              </div>
              <div className="pobocka-card pobocka-card-pronajem">
                <span className="pobocka-card-eyebrow">{locale === 'cs' ? '— TIP' : locale === 'de' ? '— TIPP' : '— TIP'}</span>
                <h2 className="pobocka-card-h2">
                  {locale === 'cs' ? 'Raději incall?' : locale === 'de' ? 'Lieber Incall?' : locale === 'uk' ? 'Краще incall?' : 'Prefer incall?'}
                </h2>
                <p className="pobocka-card-text">
                  {locale === 'cs'
                    ? 'Nabízíme i návštěvy v našich diskrétních apartmánech v Praze 3 (Žižkov), Praze 1 (Staré Město) a Praze 2 (Vinohrady). Privátní vchod, plně vybavený byt, vše v ceně.'
                    : locale === 'de'
                    ? 'Wir bieten auch Besuche in unseren diskreten Apartments in Prag 3 (Žižkov), Prag 1 (Altstadt) und Prag 2 (Vinohrady). Privater Eingang, voll ausgestattete Wohnung, alles inklusive.'
                    : locale === 'uk'
                    ? 'Ми також пропонуємо візити в наших дискретних апартаментах у Празі 3 (Жижков), Празі 1 (Старе Місто) та Празі 2 (Виногради). Приватний вхід, повністю обладнана квартира, все включено.'
                    : 'We also offer visits at our discreet apartments in Prague 3 (Žižkov), Prague 1 (Old Town) and Prague 2 (Vinohrady). Private entrance, fully equipped flat, everything included.'}
                </p>
                <Link href={localeHref(locale, "/pobocka/praha-3")} className="pobocka-pronajem-cta">
                  {locale === 'cs' ? 'Prohlédnout apartmány →' : locale === 'de' ? 'Apartments ansehen →' : locale === 'uk' ? 'Переглянути апартаменти →' : 'View apartments →'}
                </Link>
              </div>
            </div>
          ) : (
            /* Apartments: standard about + included sections */
            <div className="pobocka-grid-2col">
              <div className="pobocka-card">
                <h2 className="pobocka-card-h2">{L.aboutH}</h2>
                <p className="pobocka-card-text">
                  {lc?.intro?.[locale as 'cs' | 'en' | 'de' | 'uk'] ?? loc.description ?? L.defaultDesc(district)}
                </p>
                <ul className="pobocka-feature-list">
                  {(loc.featuresText
                    ? loc.featuresText.split('\n').map((s) => s.trim()).filter(Boolean)
                    : L.defaultFeatures
                  ).map((f) => (
                    <li key={f}>✓ {f}</li>
                  ))}
                </ul>
              </div>

              <div className="pobocka-card pobocka-card-pronajem">
                <span className="pobocka-card-eyebrow">{L.inclEyebrow}</span>
                <h2 className="pobocka-card-h2">{L.inclH}</h2>
                <p className="pobocka-card-text">{L.inclIntro}</p>
                <div className="pobocka-pronajem-includes">
                  <div className="pobocka-include-title">{L.inclTitle}</div>
                  <ul className="pobocka-include-list">
                    {L.inclItems.map((it) => (
                      <li key={it}>{it}</li>
                    ))}
                  </ul>
                </div>
                <Link href={localeHref(locale, "/divky")} className="pobocka-pronajem-cta">
                  {L.inclCta}
                </Link>
              </div>
            </div>
          )}

          {!isEscort && (
            <>
              <div className="pobocka-info-grid">
                <div className="pobocka-info-card">
                  <div className="pobocka-info-icon">🚇</div>
                  <h3>{L.transportH}</h3>
                  <p>{loc.transportText ?? L.transportDefault}</p>
                </div>
                <div className="pobocka-info-card">
                  <div className="pobocka-info-icon">💳</div>
                  <h3>{L.paymentH}</h3>
                  <p>{loc.paymentText ?? L.paymentDefault}</p>
                </div>
                <div className="pobocka-info-card">
                  <div className="pobocka-info-icon">🅿️</div>
                  <h3>{L.parkingH}</h3>
                  <p>{loc.parkingText ?? L.parkingDefault}</p>
                </div>
              </div>

              {/* Map */}
              {(() => {
                const MAP_QUERIES: Record<string, string> = {
                  'praha-3': 'Kostnické+náměstí,+Žižkov,+Praha+3',
                  'praha-2': 'Náměstí+Míru,+Praha+2,+Vinohrady',
                  'nove-mesto': 'Nové+Město,+Praha+1',
                  'praha-1': 'Staré+Město,+Praha+1',
                  'praha-5': 'Anděl,+Praha+5',
                  'vinohrady': 'Náměstí+Míru,+Praha+2,+Vinohrady',
                };
                const mapQuery = MAP_QUERIES[slug];
                if (!mapQuery) return null;
                const mapLabel = locale === 'cs' ? 'Okolí apartmánu' : locale === 'de' ? 'Umgebung' : locale === 'uk' ? 'Околиці' : 'Neighborhood';
                return (
                  <div style={{ marginTop: '24px' }}>
                    <h3 style={{
                      fontSize: '14px', fontWeight: 700, textTransform: 'uppercase' as const,
                      letterSpacing: '0.08em', color: 'var(--color-text-muted)',
                      marginBottom: '12px',
                    }}>
                      📍 {mapLabel}
                    </h3>
                    <div style={{
                      borderRadius: '14px', overflow: 'hidden',
                      border: '1px solid var(--color-line)',
                      aspectRatio: '16/9', maxHeight: '320px',
                    }}>
                      <iframe
                        src={`https://www.google.com/maps?q=${mapQuery}&output=embed&z=15`}
                        width="100%"
                        height="100%"
                        style={{ border: 0, display: 'block', filter: 'invert(0.9) hue-rotate(180deg) brightness(0.95) contrast(0.9)' }}
                        allowFullScreen
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                        title={mapLabel}
                      />
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </section>

      {/* Related hashtag categories at this apartment */}
      {lc && lc.relatedHashtags.length > 0 && (
        <section className="pobocka-section">
          <div className="container">
            <h2 className="lp-h2" style={{ marginBottom: '16px' }}>{relatedHashtagsLbl}</h2>
            <div className="lp-related-chips" style={{ maxWidth: 720, margin: '0 auto' }}>
              {lc.relatedHashtags.map((h) => (
                <a key={h} href={`${localePrefix}/hashtag/${h}`} className="lp-related-chip">
                  #{h}
                </a>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      {faq.length > 0 && (
        <section className="pobocka-section">
          <div className="container">
            <h2 className="lp-h2">{faqLbl}</h2>
            <div className="lp-faq-list">
              {faq.map((item, i) => (
                <details key={i} className="lp-faq-item">
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Apartment Reviews Section */}
      <section className="apt-section">
        <div className="container">
          {/* Divider heading */}
          <div className="apt-divider">
            <div className="apt-divider-line" />
            <h2>{L.reviewsH}</h2>
            <div className="apt-divider-line" />
          </div>

          {/* Big centered score */}
          {ratingStats.totalReviews > 0 && (
            <div className="apt-score-hero">
              <div className="apt-score-big">
                {ratingStats.avgRating}<span className="apt-score-slash">/5</span>
              </div>
              <div className="apt-score-label">{L.reviewsCount(ratingStats.totalReviews)}</div>
              <div className="apt-score-bars">
                {ratingStats.avgCleanliness != null && (
                  <div className="apt-score-bar">
                    <span className="apt-score-bar-label">✨ {L.cleanlinessLbl}</span>
                    <div className="apt-score-bar-track">
                      <div className="apt-score-bar-fill" style={{ width: `${(ratingStats.avgCleanliness / 5) * 100}%` }} />
                    </div>
                    <span className="apt-score-bar-val">{ratingStats.avgCleanliness}</span>
                  </div>
                )}
                {ratingStats.avgDiscretion != null && (
                  <div className="apt-score-bar">
                    <span className="apt-score-bar-label">🤫 {L.discretionLbl}</span>
                    <div className="apt-score-bar-track">
                      <div className="apt-score-bar-fill" style={{ width: `${(ratingStats.avgDiscretion / 5) * 100}%` }} />
                    </div>
                    <span className="apt-score-bar-val">{ratingStats.avgDiscretion}</span>
                  </div>
                )}
                {ratingStats.avgComfort != null && (
                  <div className="apt-score-bar">
                    <span className="apt-score-bar-label">🛋️ {L.comfortLbl}</span>
                    <div className="apt-score-bar-track">
                      <div className="apt-score-bar-fill" style={{ width: `${(ratingStats.avgComfort / 5) * 100}%` }} />
                    </div>
                    <span className="apt-score-bar-val">{ratingStats.avgComfort}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Success / Error messages */}
          {sp.sent === 'ok' && (
            <div className="apt-review-msg apt-review-msg-ok">{L.reviewSent}</div>
          )}
          {sp.error === 'validation' && (
            <div className="apt-review-msg apt-review-msg-err">{L.reviewValidation}</div>
          )}
          {sp.error === 'ratelimit' && (
            <div className="apt-review-msg apt-review-msg-err">{L.reviewRateLimit}</div>
          )}

          {/* Review cards — bento grid */}
          {reviews.length > 0 && (
            <div className="apt-reviews-grid">
              {reviews.map((r) => {
                const vibe = r.rating >= 5 ? 'fire' : r.rating >= 4 ? 'gem' : r.rating >= 3 ? 'ok' : 'meh';
                const vibeEmoji = r.rating >= 5 ? '🔥' : r.rating >= 4 ? '💎' : r.rating >= 3 ? '👌' : '😐';
                const vibeText = r.rating >= 5 ? 'Perfect' : r.rating >= 4 ? 'Great' : r.rating >= 3 ? 'Good' : 'Meh';
                return (
                  <div key={r.id} className="apt-rcard">
                    <div className="apt-rcard-sentiment">{vibeEmoji}</div>
                    <p className="apt-rcard-text">{r.content}</p>
                    <div className="apt-rcard-bottom">
                      <div className="apt-rcard-avatar">{r.authorName.charAt(0).toUpperCase()}</div>
                      <div className="apt-rcard-info">
                        <div className="apt-rcard-name">{r.authorName}</div>
                        <div className="apt-rcard-date">{new Date(r.createdAt).toLocaleDateString(locale === 'cs' ? 'cs-CZ' : locale === 'de' ? 'de-DE' : locale === 'uk' ? 'uk-UA' : 'en-GB')}</div>
                      </div>
                      <span className="apt-rcard-badge" data-vibe={vibe}>{vibeText}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Review form */}
          {!isUpcoming && (
            <div className="apt-form-card">
              <h3 className="apt-form-title">{L.reviewFormH}</h3>
              <form action={submitApartmentReview} className="apt-form">
                <input type="hidden" name="location_id" value={loc.id} />
                <input type="hidden" name="location_slug" value={slug} />
                <div style={{ position: 'absolute', left: '-9999px' }} aria-hidden="true">
                  <input type="text" name="website" tabIndex={-1} autoComplete="off" />
                </div>

                {/* Name field */}
                <div className="apt-field">
                  <label className="apt-field-label" htmlFor="author_name">{L.reviewNameLbl}</label>
                  <input id="author_name" name="author_name" type="text" required placeholder={L.reviewNamePh} className="apt-input" />
                </div>

                {/* Emoji rating picker */}
                <div className="apt-field">
                  <label className="apt-field-label">{L.reviewRatingLbl}</label>
                  <div className="apt-emoji-picker">
                    {[
                      { val: '5', icon: '🔥', text: 'Perfect' },
                      { val: '4', icon: '💎', text: 'Great' },
                      { val: '3', icon: '👌', text: 'Good' },
                      { val: '2', icon: '😐', text: 'Meh' },
                      { val: '1', icon: '👎', text: 'Bad' },
                    ].map((opt) => (
                      <div key={opt.val} className="apt-emoji-opt">
                        <input type="radio" name="rating" id={`rating-${opt.val}`} value={opt.val} required />
                        <label htmlFor={`rating-${opt.val}`} className="apt-emoji-label">
                          <span className="apt-emoji-label-icon">{opt.icon}</span>
                          <span className="apt-emoji-label-text">{opt.text}</span>
                        </label>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Sub-ratings — pill selectors */}
                <div className="apt-sub-ratings">
                  {[
                    { name: 'cleanliness', emoji: '✨', label: L.cleanlinessLbl },
                    { name: 'discretion', emoji: '🤫', label: L.discretionLbl },
                    { name: 'comfort', emoji: '🛋️', label: L.comfortLbl },
                  ].map((cat) => (
                    <div key={cat.name} className="apt-sub-rating-group">
                      <label className="apt-field-label">{cat.emoji} {cat.label}</label>
                      <div className="apt-sub-pills">
                        {['1', '2', '3', '4', '5'].map((v) => (
                          <div key={v} className="apt-sub-pill">
                            <input type="radio" name={cat.name} id={`${cat.name}-${v}`} value={v} />
                            <label htmlFor={`${cat.name}-${v}`} className="apt-sub-pill-label">{v}</label>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Comment */}
                <div className="apt-field">
                  <label className="apt-field-label" htmlFor="content">{L.reviewCommentLbl}</label>
                  <textarea id="content" name="content" required minLength={10} rows={4} placeholder={L.reviewCommentPh} className="apt-input" />
                </div>

                <button type="submit" className="apt-submit">{L.reviewSubmit}</button>
              </form>
            </div>
          )}
        </div>
      </section>

      {others.length > 0 && (
        <section className="pobocka-others">
          <div className="container">
            <h2 className="pobocka-others-h2">{L.othersH}</h2>
            <div className="pobocka-others-grid">
              {others.map((o) => (
                <Link key={o.id} href={localeHref(locale, `/pobocka/${o.name}`)} className="pobocka-other-card">
                  <span className="pobocka-other-icon">🏠</span>
                  <div>
                    <div className="pobocka-other-name">{o.displayName}</div>
                    <div className="pobocka-other-district">{o.district ?? L.cityFallback}</div>
                  </div>
                  <span className="pobocka-other-arrow">→</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
