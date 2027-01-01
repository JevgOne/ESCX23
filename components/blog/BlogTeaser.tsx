import { Link } from '@/i18n/navigation';
import { getBlogPosts } from '@/lib/queries';

interface BlogTeaserProps {
  locale: string;
  limit?: number;
}

const LABELS: Record<string, { eyebrow: string; heading: string; allLink: string; readMore: string; readUnit: string }> = {
  cs: { eyebrow: '— Blog', heading: 'Nejnovější články', allLink: 'Všechny články →', readMore: 'Číst více →', readUnit: 'min čtení' },
  en: { eyebrow: '— Blog', heading: 'Latest Articles', allLink: 'All articles →', readMore: 'Read more →', readUnit: 'min read' },
  de: { eyebrow: '— Blog', heading: 'Neueste Artikel', allLink: 'Alle Artikel →', readMore: 'Mehr lesen →', readUnit: 'Min. Lesen' },
  uk: { eyebrow: '— Blog', heading: 'Останні статті', allLink: 'Усі статті →', readMore: 'Читати далі →', readUnit: 'хв читання' },
};

export default async function BlogTeaser({ locale, limit = 3 }: BlogTeaserProps) {
  // Blog is only available in CS and EN
  const blogLocale = locale === 'cs' ? 'cs' : 'en';
  const posts = await getBlogPosts(blogLocale, limit, 0);

  if (posts.length === 0) return null;

  const l = LABELS[locale] ?? LABELS.en;

  return (
    <section className="blog-teaser section">
      <div className="container">
        <div className="section-head">
          <div className="section-eyebrow">{l.eyebrow}</div>
          <h2 className="section-h2">{l.heading}</h2>
        </div>
        <div className="blog-grid" style={{ paddingTop: 0, paddingBottom: 0 }}>
          {posts.map((post) => (
            <Link
              key={post.id}
              href={{ pathname: '/blog/[slug]', params: { slug: post.slug } }}
              className="blog-card"
            >
              {post.coverUrl && (
                <div className="blog-card-cover">
                  <img src={post.coverUrl} alt={post.title} loading="lazy" />
                </div>
              )}
              <div className="blog-card-body">
                {post.tags.length > 0 && (
                  <div className="blog-card-vtags" style={{ marginBottom: 8 }}>
                    {post.tags.slice(0, 2).map((tag) => (
                      <span key={tag.slug} className="blog-card-vtag">{tag.name}</span>
                    ))}
                  </div>
                )}
                <div className="blog-card-title">{post.title}</div>
                {post.excerpt && <div className="blog-card-excerpt">{post.excerpt}</div>}
                <div className="blog-card-footer">
                  <div className="blog-card-meta">
                    <span>{post.readingTime} {l.readUnit}</span>
                  </div>
                  <div className="blog-read-more">{l.readMore}</div>
                </div>
              </div>
            </Link>
          ))}
        </div>
        <div style={{ textAlign: 'center', marginTop: 24 }}>
          <Link href="/blog" className="btn btn-ghost" style={{ display: 'inline-block' }}>
            {l.allLink}
          </Link>
        </div>
      </div>
    </section>
  );
}
