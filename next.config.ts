import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

const config: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '12mb',
    },
  },
  outputFileTracingIncludes: {
    '/api/telegram': ['./lib/fonts/**/*'],
    '/api/telegram/route': ['./lib/fonts/**/*'],
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: '*.public.blob.vercel-storage.com' },
    ],
  },
  serverExternalPackages: ['@libsql/client', '@vercel/blob', 'sharp'],
  async redirects() {
    return [
      // non-www → www (permanent 301)
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'lovelygirls.cz' }],
        destination: 'https://www.lovelygirls.cz/:path*',
        permanent: true,
      },
      // old Vercel preview → www (permanent 301)
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'escx23.vercel.app' }],
        destination: 'https://www.lovelygirls.cz/:path*',
        permanent: true,
      },

      // === A) Profile old URLs ===
      { source: '/cs/girls/:slug', destination: '/cs/divka/:slug', permanent: true },
      { source: '/cs/profily/:slug', destination: '/cs/divka/:slug', permanent: true },
      { source: '/cs/profiles', destination: '/cs/divky', permanent: true },
      { source: '/cz/profiles', destination: '/cs/divky', permanent: true },
      // EN old profile URL pattern — `/girls` itself (no slug) stays the live EN listing
      // page, this only matches when a slug segment follows it.
      { source: '/girls/:slug', destination: '/girl/:slug', permanent: true },
      { source: '/girls-cz/:slug', destination: '/cs/profil/:slug', permanent: true },
      { source: '/girls-cz', destination: '/cs/divky', permanent: true },

      // Old URL slugs → new SEO keyword URLs (301 redirects)
      { source: '/cs/faq', destination: '/cs/caste-dotazy', permanent: true },
      { source: '/de/faq', destination: '/de/haeufige-fragen', permanent: true },
      { source: '/uk/faq', destination: '/uk/zapytannya', permanent: true },
      { source: '/location/:slug', destination: '/apartment/:slug', permanent: true },

      // Old /profile/ and /profil/ → new /girl/ and /divka/ (SEO keyword URLs)
      { source: '/profile/:slug', destination: '/girl/:slug', permanent: true },
      { source: '/cs/profil/:slug', destination: '/cs/divka/:slug', permanent: true },
      { source: '/de/profil/:slug', destination: '/de/maedchen/:slug', permanent: true },
      { source: '/uk/profil/:slug', destination: '/uk/divchyna/:slug', permanent: true },
      { source: '/en/profile/:slug', destination: '/girl/:slug', permanent: true },

      // === B) Landing pages ===
      { source: '/cs/landing/escort-prague', destination: '/cs/hashtag/escort-praha', permanent: true },
      { source: '/cs/landing/escort-praha', destination: '/cs/hashtag/escort-praha', permanent: true },
      { source: '/cs/landing/companions-prague', destination: '/cs/divky', permanent: true },
      { source: '/cs/landing/spolecnice-praha', destination: '/cs/hashtag/spolecnice-praha', permanent: true },
      { source: '/cs/landing/blondynky', destination: '/cs/hashtag/blondynky-praha', permanent: true },
      { source: '/cs/landing/brunetky', destination: '/cs/hashtag/brunetky-praha', permanent: true },
      { source: '/cs/landing/gfe', destination: '/cs/hashtag/gfe-praha', permanent: true },
      { source: '/cs/landing/studentky', destination: '/cs/hashtag/studentky-praha', permanent: true },
      { source: '/cs/landing/vinohrady', destination: '/cs/pobocka/praha-2', permanent: true },
      { source: '/cs/landing/zizkov', destination: '/cs/pobocka/praha-3', permanent: true },
      { source: '/cs/landing/sex-praha', destination: '/cs/hashtag/sex-praha', permanent: true },
      { source: '/cs/landing/privat-praha', destination: '/cs/divky', permanent: true },
      { source: '/cs/landing/girlfriend-experience-praha', destination: '/cs/hashtag/gfe-praha', permanent: true },
      { source: '/cs/landing/nonstop-escort-praha', destination: '/cs/rozvrh', permanent: true },
      { source: '/cs/landing/outcall-escort-praha', destination: '/cs/divky', permanent: true },
      // Duo is a service we actually run (threesome_fmf), so send the intent
      // to the service page instead of dumping it on the full listing.
      { source: '/cs/landing/duo-escort-praha', destination: '/cs/sluzba/threesome_fmf', permanent: true },
      { source: '/cs/landing/eroticke-masaze-praha', destination: '/cs/divky', permanent: true },
      { source: '/cs/landing/vip-escort-praha', destination: '/cs/hashtag/vip-escort-praha', permanent: true },
      // landing catchall
      { source: '/cs/landing/:slug', destination: '/cs/', permanent: true },

      // === C) Blog old URLs ===
      // Renamed-slug overrides MUST come before the generic /blog-cs/:slug catch-all
      // below, or that one matches first and redirects to the old (now nonexistent) slug.
      { source: '/blog-cs/jak-si-vybrat-spolecnici-v-praze-elegantne-a-bez-stresu', destination: '/cs/blog/jak-vybrat-spolecnici-praha', permanent: true },
      { source: '/blog-cs/:slug', destination: '/cs/blog/:slug', permanent: true },
      { source: '/blogs-cz/:slug', destination: '/cs/blog/:slug', permanent: true },
      // Old EN article slugs → today's slug (content restored/renamed under new titles)
      { source: '/blog/escort-outcall-prague-a-calm-hotel-guide', destination: '/blog/outcall-do-hotelu-v-praze-prakticky-pruvodce', permanent: true },
      { source: '/blog/escort-prague-availability-how-to-read-todays-shifts', destination: '/blog/kalendar-dostupnosti-jak-ho-cist-a-rychle-domluvit', permanent: true },
      { source: '/blog/erotic-stories-elevator-at-dusk', destination: '/blog/eroticka-povidka-vytah-za-soumraku', permanent: true },
      { source: '/blog/discreet-incall-prague-how-it-works', destination: '/blog/soukrome-apartmany-escort-praha', permanent: true },
      { source: '/en/blog/proc-volit-overenou-escort-agenturu-v-praze-pred-soukromymi-inzeraty', destination: '/blog/jak-vybrat-spolecnici-praha', permanent: true },
      // Old interview section — all slugs → blog index (interviews don't exist as blog posts)
      { source: '/interview-cs/:slug', destination: '/cs/blog', permanent: true },
      { source: '/interview/:slug', destination: '/blog', permanent: true },

      // === D) Old locale/structural URLs ===
      { source: '/cz/main', destination: '/cs/', permanent: true },
      { source: '/cs/main', destination: '/cs/', permanent: true },
      { source: '/cz/pricing', destination: '/cs/cenik', permanent: true },
      { source: '/cs/pricing', destination: '/cs/cenik', permanent: true },
      { source: '/cz/schedule', destination: '/cs/rozvrh', permanent: true },
      { source: '/cs/schedule', destination: '/cs/rozvrh', permanent: true },
      { source: '/cs/discount', destination: '/cs/slevy', permanent: true },
      { source: '/cs/sluzby', destination: '/cs/divky', permanent: true },
      { source: '/cz/blog', destination: '/cs/blog', permanent: true },
      { source: '/cz/faq', destination: '/cs/caste-dotazy', permanent: true },

      // === D2) Location neighborhood aliases → canonical district slugs ===
      { source: '/cs/pobocka/vinohrady', destination: '/cs/pobocka/praha-2', permanent: true },
      { source: '/cs/pobocka/nove-mesto', destination: '/cs/pobocka/praha-2', permanent: true },
      { source: '/cs/pobocka/zizkov', destination: '/cs/pobocka/praha-3', permanent: true },
      { source: '/cs/pobocka/smichov', destination: '/cs/pobocka/praha-5', permanent: true },
      { source: '/cs/pobocka/stare-mesto', destination: '/cs/pobocka/praha-2', permanent: true },
      { source: '/cs/pobocka/praha-1', destination: '/cs/pobocka/praha-2', permanent: true },
      { source: '/apartment/vinohrady', destination: '/apartment/praha-2', permanent: true },
      { source: '/apartment/nove-mesto', destination: '/apartment/praha-2', permanent: true },
      { source: '/apartment/zizkov', destination: '/apartment/praha-3', permanent: true },
      { source: '/apartment/smichov', destination: '/apartment/praha-5', permanent: true },
      { source: '/apartment/stare-mesto', destination: '/apartment/praha-2', permanent: true },
      { source: '/apartment/praha-1', destination: '/apartment/praha-2', permanent: true },
      { source: '/de/standort/vinohrady', destination: '/de/standort/praha-2', permanent: true },
      { source: '/de/standort/zizkov', destination: '/de/standort/praha-3', permanent: true },
      { source: '/de/standort/smichov', destination: '/de/standort/praha-5', permanent: true },
      { source: '/de/standort/stare-mesto', destination: '/de/standort/praha-2', permanent: true },
      { source: '/uk/lokatsiya/vinohrady', destination: '/uk/lokatsiya/praha-2', permanent: true },
      { source: '/uk/lokatsiya/zizkov', destination: '/uk/lokatsiya/praha-3', permanent: true },
      { source: '/uk/lokatsiya/smichov', destination: '/uk/lokatsiya/praha-5', permanent: true },
      { source: '/uk/lokatsiya/stare-mesto', destination: '/uk/lokatsiya/praha-2', permanent: true },

      // === E) WordPress-era / bare URLs ===
      { source: '/profily/:slug/opengraph-image', destination: '/girl/:slug', permanent: true },
      { source: '/:locale/soukromi/opengraph-image', destination: '/:locale/', permanent: true },
      { source: '/escort-praha', destination: '/cs/hashtag/escort-praha', permanent: true },
      { source: '/escort-prague', destination: '/hashtag/escort-prague', permanent: true },
      { source: '/bdsm', destination: '/blog', permanent: true },
      { source: '/author/:slug', destination: '/cs/', permanent: true },
      { source: '/home', destination: '/', permanent: true },
      { source: '/en/home', destination: '/', permanent: true },
      // WordPress /slecny/ profile URLs (GSC shows zoey, nana, dona-5, sheron-en)
      { source: '/slecny/:slug', destination: '/cs/divky', permanent: true },
      { source: '/en/slecny/:slug', destination: '/girls', permanent: true },
      { source: '/:locale/slecny/:slug', destination: '/cs/divky', permanent: true },
      // Garbage URL Google found
      { source: '/$', destination: '/', permanent: true },
      // Cross-locale opengraph-image 404s (pages without OG image route handlers)
      { source: '/:locale/sluzba/:slug/opengraph-image', destination: '/:locale/', permanent: true },
      { source: '/:locale/recenze/opengraph-image', destination: '/:locale/', permanent: true },
      { source: '/:locale/podminky/opengraph-image', destination: '/:locale/', permanent: true },
      { source: '/:locale/hashtag/:slug/opengraph-image', destination: '/:locale/', permanent: true },
      { source: '/:locale/profily/:slug/opengraph-image', destination: '/:locale/', permanent: true },
      { source: '/kontakt/opengraph-image', destination: '/', permanent: true },

      // === F) WordPress ghost URLs ===
      { source: '/wp-login.php', destination: '/', permanent: true },
      { source: '/xmlrpc.php', destination: '/', permanent: true },
      { source: '/wp-cron.php', destination: '/', permanent: true },
      { source: '/wp-sitemap-posts-:slug.xml', destination: '/sitemap.xml', permanent: true },
      { source: '/wp-sitemap-taxonomies-:slug.xml', destination: '/sitemap.xml', permanent: true },
      { source: '/feed', destination: '/', permanent: true },
      { source: '/.well-known/security.txt', destination: '/', permanent: true },

      // === G) Old sitemaps ===
      { source: '/slecny-sitemap.xml', destination: '/sitemap.xml', permanent: true },
      { source: '/page-sitemap.xml', destination: '/sitemap.xml', permanent: true },
      { source: '/wp-sitemap.xml', destination: '/sitemap.xml', permanent: true },
      { source: '/sitemap_index.xml', destination: '/sitemap.xml', permanent: true },

      // === G) Legacy Secretstory URLs, every locale ===
      // The rules above only ever covered /cs. EN is the default locale with no
      // prefix and de/uk exist too, so /main, /sluzby/*, /praktiky/* and
      // /profily/* stayed dead — 128 URLs still pulling ~930 clicks a quarter
      // into 404s, several of them ranking in the top 5.
      ...(() => {
        // Localised path segments, verified against production.
        const L = {
          '':    { girls: '/girls',       pricing: '/pricing',    service: '/service',     profile: '/girl',        hashtag: '/hashtag',    schedule: '/schedule',      root: '/' },
          // EN is prefix-free, so without this /en/praktiky/bdsm takes two hops:
          // next-intl strips the prefix (307), and only the resulting
          // /praktiky/bdsm matches the rule below (308). Same targets as ''.
          '/en': { girls: '/girls',       pricing: '/pricing',    service: '/service',     profile: '/girl',        hashtag: '/hashtag',    schedule: '/schedule',      root: '/' },
          '/cs': { girls: '/cs/divky',    pricing: '/cs/cenik',  service: '/cs/sluzba',   profile: '/cs/divka',    hashtag: '/cs/hashtag', schedule: '/cs/rozvrh',    root: '/cs' },
          '/de': { girls: '/de/maedchen', pricing: '/de/preise', service: '/de/leistung', profile: '/de/maedchen', hashtag: '/de/hashtag', schedule: '/de/zeitplan',  root: '/de' },
          '/uk': { girls: '/uk/divchata', pricing: '/uk/tsiny',  service: '/uk/posluha',  profile: '/uk/divchyna', hashtag: '/uk/hashtag', schedule: '/uk/rozklad',   root: '/uk' },
        };

        // Old /sluzby/* used Czech marketing slugs; the live catalogue uses the
        // English keys below. Anything with no counterpart goes to the listing.
        const SERVICE_SLUG: Record<string, string> = {
          'oral-bez-ochrany': 'blowjob_no_condom',
          'oral-s-ochranou': 'blowjob_condom',
          'hluboky-oral': 'deepthroat',
          'eroticka-masaz': 'erotic_massage',
          'nohy-fetis': 'foot_fetish',
          'strikani-do-obliceje': 'cof',
          'strikani-do-ust': 'cim',
          'strikani-na-telo': 'cum_on_body',
          'strikani-divky': 'cum_on_body',
          'bdsm-lehke': 'light_sm',
          'hrani-roli': 'role_play',
          'analni-sex': 'anal_girl',
          'polyknuti': 'swallow',
          'klasicky-sex': 'classic',
          'francouzske-libani': 'kissing',
          'poloha-69': '69',
          'prostatova-masaz': 'prostate_massage',
          'pse-pornstar-zkusenost': 'hard_sex',
          'duo-service': 'threesome_fmf',
          'mazleni': 'cuddling',
          'masaz-prostaty': 'prostate_massage',
          'nataceni-bez-obliceje': 'filming_no_face',
          'pansky-anal': 'anal_man',
          'piss-active': 'piss_active',
          'rimming-passive': 'rimming_passive',
          'rollenspiel': 'role_play',
          'striptyz': 'striptease',
          'eroticke-pomucky': 'toys',
          'zlaty-dest': 'piss_active',
          'vip-escort': 'girlfriend_experience',
          'dinner-date': 'girlfriend_experience',
          'travel-companion': 'girlfriend_experience',
          'incall': 'classic',
          'outcall': 'classic',
          'bdsm': 'light_sm',
        };
        // Format/marketing pages with no service page behind them.
        const TO_PRICING = ['overnight'];
        const TO_HASHTAG: Record<string, string> = { 'gfe-zkusenost-pritelkyne': 'gfe-praha' };

        const out: { source: string; destination: string; permanent: boolean }[] = [];
        for (const [prefix, path] of Object.entries(L)) {
          // /praktiky/* kept today's slugs, so it is a straight path rename
          out.push({ source: `${prefix}/praktiky/:slug`, destination: `${path.service}/:slug`, permanent: true });
          out.push({ source: `${prefix}/praktiky`, destination: path.girls, permanent: true });

          for (const [from, to] of Object.entries(SERVICE_SLUG)) {
            out.push({ source: `${prefix}/sluzby/${from}`, destination: `${path.service}/${to}`, permanent: true });
            // The mapping above only ever covered the old /sluzby/ path. Google also
            // crawled old marketing slugs glued onto today's /sluzba (etc.) path —
            // same fix, just under the live prefix.
            out.push({ source: `${path.service}/${from}`, destination: `${path.service}/${to}`, permanent: true });
          }
          for (const slug of TO_PRICING) {
            out.push({ source: `${prefix}/sluzby/${slug}`, destination: path.pricing, permanent: true });
          }
          for (const [from, to] of Object.entries(TO_HASHTAG)) {
            out.push({ source: `${prefix}/sluzby/${from}`, destination: `${path.hashtag}/${to}`, permanent: true });
          }
          // everything else under /sluzby, plus the index itself
          out.push({ source: `${prefix}/sluzby/:slug`, destination: path.girls, permanent: true });
          out.push({ source: `${prefix}/sluzby`, destination: path.girls, permanent: true });

          out.push({ source: `${prefix}/profily/:slug`, destination: `${path.profile}/:slug`, permanent: true });
          out.push({ source: `${prefix}/profiles/:slug`, destination: `${path.profile}/:slug`, permanent: true });
          out.push({ source: `${prefix}/main`, destination: path.root, permanent: true });

          // Hashtags that no longer exist in the catalogue
          for (const dead of ['asiatky', 'zrale-zeny', 'privatni-sluzby', 'modelky-praha', 'zrzky-praha', 'vysoke-holky', 'vip-holky', 'silikonove-prsa', 'atleticke-telo', 'bujne-tvary', 'latinky', 'polykani', 'tipy', 'vystrik-na-telo', 'prirodni-krasa', 'slovenske-holky', 'hot-holky-praha', 'mlade-holky', 'dokonale-telo', 'krasne-holky', 'modre-oci', 'dlouhe-vlasy', 'sexy-holky', 'plne-rty']) {
            out.push({ source: `${prefix}/hashtag/${dead}`, destination: path.girls, permanent: true });
          }

          // /landing/* existed for every locale, not just /cs
          if (prefix !== '/cs') {
            out.push({ source: `${prefix}/landing/nonstop-escort-praha`, destination: path.schedule, permanent: true });
            out.push({ source: `${prefix}/landing/:slug`, destination: path.girls, permanent: true });
          }
        }
        return out;
      })(),

      // === Wildcard /cz → /cs (MUST be last) ===
      { source: '/cz/:path*', destination: '/cs/:path*', permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: '/admin/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/studio/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/:locale/admin/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/:locale/studio/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ];
  },
};

export default withNextIntl(config);
