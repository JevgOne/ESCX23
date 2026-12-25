interface ServiceOption {
  slug: string;
  name_cs: string;
  name_en: string;
  name_de: string;
  name_uk: string;
  category: string;
  count: number;
}

interface FiltersBarProps {
  searchParams: { status?: string; q?: string; sort?: string; service?: string; type?: string; page?: string };
  searchPlaceholder: string;
  labelAll: string;
  labelAvailable: string;
  sortNewest: string;
  sortName: string;
  sortAvailableFirst: string;
  labelFilter: string;
  services?: ServiceOption[];
  locale?: string;
  servicesLabel?: string;
  servicesAllLabel?: string;
}

const LABELS: Record<string, { all: string; available: string; sortBy: string; filter: string; service: string; serviceAny: string; typeAll: string; typeApartment: string; typeEscort: string }> = {
  cs: { all: 'Všechny', available: 'Online nyní', sortBy: 'Řadit', filter: 'Filtrovat', service: 'Služby', serviceAny: 'Jakákoli', typeAll: 'Všechny', typeApartment: 'V apartmánu', typeEscort: 'Escort' },
  en: { all: 'All', available: 'Online now', sortBy: 'Sort', filter: 'Filter', service: 'Service', serviceAny: 'Any', typeAll: 'All', typeApartment: 'Apartment', typeEscort: 'Escort' },
  de: { all: 'Alle', available: 'Jetzt online', sortBy: 'Sortieren', filter: 'Filtern', service: 'Service', serviceAny: 'Beliebig', typeAll: 'Alle', typeApartment: 'Apartment', typeEscort: 'Escort' },
  uk: { all: 'Усі', available: 'Онлайн зараз', sortBy: 'Сортувати', filter: 'Фільтр', service: 'Послуги', serviceAny: 'Будь-яка', typeAll: 'Усі', typeApartment: 'Апартамент', typeEscort: 'Ескорт' },
};

function nameFor(s: ServiceOption, locale: string): string {
  const key = `name_${locale}` as keyof ServiceOption;
  return String(s[key] ?? s.name_en ?? s.slug);
}

const hasActiveFilter = (sp: FiltersBarProps['searchParams']) =>
  !!(sp.status || sp.q || sp.sort || sp.service || sp.type);

export default function FiltersBar({
  searchParams,
  searchPlaceholder,
  services = [],
  locale = 'cs',
}: FiltersBarProps) {
  const currentStatus = searchParams.status ?? '';
  const currentSort = searchParams.sort ?? '';
  const currentService = searchParams.service ?? '';
  const currentType = searchParams.type ?? '';
  const currentQ = searchParams.q ?? '';
  const L = LABELS[locale] ?? LABELS.en;
  const active = hasActiveFilter(searchParams);

  const filterContent = (
    <form method="GET" className="filter-form-v2">
      {/* Row 1: search + status pills + sort + submit */}
      <div className="filter-row-top">
        <div className="filter-search-v2">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            type="text"
            name="q"
            defaultValue={currentQ}
            placeholder={searchPlaceholder}
          />
        </div>

        <div className="filter-status-toggle">
          <label className={`filter-toggle-opt${currentStatus === '' ? ' is-active' : ''}`}>
            <input type="radio" name="status" value="" defaultChecked={currentStatus === ''} />
            <span>{L.all}</span>
          </label>
          <label className={`filter-toggle-opt${currentStatus === 'available' ? ' is-active' : ''}`}>
            <input type="radio" name="status" value="available" defaultChecked={currentStatus === 'available'} />
            <span className="filter-online-dot" />
            <span>{L.available}</span>
          </label>
        </div>

        <div className="filter-type-toggle">
          <label className={`filter-toggle-opt${currentType === '' ? ' is-active' : ''}`}>
            <input type="radio" name="type" value="" defaultChecked={currentType === ''} />
            <span>{L.typeAll}</span>
          </label>
          <label className={`filter-toggle-opt${currentType === 'apartment' ? ' is-active' : ''}`}>
            <input type="radio" name="type" value="apartment" defaultChecked={currentType === 'apartment'} />
            <span>{L.typeApartment}</span>
          </label>
          <label className={`filter-toggle-opt${currentType === 'escort_only' ? ' is-active' : ''}`}>
            <input type="radio" name="type" value="escort_only" defaultChecked={currentType === 'escort_only'} />
            <span>{L.typeEscort}</span>
          </label>
        </div>

        <div className="filter-sort-wrap">
          <span className="filter-sort-label">{L.sortBy}</span>
          <select name="sort" className="filter-sort-v2" defaultValue={currentSort}>
            <option value="">A–Z</option>
            <option value="newest">{locale === 'cs' ? 'Nejnovější' : locale === 'de' ? 'Neueste' : locale === 'uk' ? 'Найновіші' : 'Newest'}</option>
            <option value="available_first">{locale === 'cs' ? 'Online první' : locale === 'de' ? 'Online zuerst' : locale === 'uk' ? 'Онлайн перші' : 'Online first'}</option>
          </select>
        </div>

        <button type="submit" className="filter-submit-v2">{L.filter}</button>
      </div>

      {/* Row 2: service chips */}
      {services.length > 0 && (
        <div className="filter-services-row">
          <span className="filter-services-label">{L.service}:</span>
          <div className="filter-chips-scroller">
            <button
              type="submit"
              name="service"
              value=""
              className={`filter-svc-chip${currentService === '' ? ' is-active' : ''}`}
            >
              ✦ {L.serviceAny}
            </button>
            {services.map((s) => (
              <button
                key={s.slug}
                type="submit"
                name="service"
                value={s.slug}
                className={`filter-svc-chip${currentService === s.slug ? ' is-active' : ''}`}
                title={`${nameFor(s, locale)} (${s.count})`}
              >
                {nameFor(s, locale)}
              </button>
            ))}
          </div>
        </div>
      )}
    </form>
  );

  return (
    <div className="filter-bar-v2">
      <div className="container">
        {/* Desktop: always visible */}
        <div className="filter-desktop-only">
          {filterContent}
        </div>
        {/* Mobile: collapsible */}
        <details className="filter-mobile-only" open={active || undefined}>
          <summary className="filter-mobile-toggle">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18" aria-hidden="true">
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="18" x2="20" y2="18" />
              <circle cx="8" cy="6" r="1.5" fill="currentColor" />
              <circle cx="16" cy="12" r="1.5" fill="currentColor" />
              <circle cx="10" cy="18" r="1.5" fill="currentColor" />
            </svg>
            <span>{L.filter}</span>
            {active && <span className="filter-mobile-badge" />}
          </summary>
          {filterContent}
        </details>
      </div>
    </div>
  );
}
