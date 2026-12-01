import { getTranslations } from 'next-intl/server';
import { getNewGirls } from '@/lib/queries';
import FeaturedNewCarousel from './FeaturedNewCarousel';

interface FeaturedNewProps {
  locale: string;
}

const META: Record<string, { yo: string; bust: string }> = {
  cs: { yo: 'let', bust: 'Prsa' },
  en: { yo: 'y/o', bust: 'Bust' },
  de: { yo: 'Jahre', bust: 'Brust' },
  uk: { yo: 'років', bust: 'Бюст' },
};

export default async function FeaturedNew({ locale }: FeaturedNewProps) {
  const t = await getTranslations({ locale, namespace: 'homepage.featuredNew' });
  const girls = await getNewGirls();
  const M = META[locale] ?? META.en;

  if (girls.length === 0) return null;

  return (
    <FeaturedNewCarousel
      girls={girls}
      labels={{ badge: t('badge'), sub: t('sub'), linkText: t('link_text'), yo: M.yo, bust: M.bust }}
      locale={locale}
    />
  );
}
