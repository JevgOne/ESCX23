'use client';

import { useState, useEffect } from 'react';
import { Link } from '@/i18n/navigation';
import { photoUrl } from '@/lib/photoUrl';
import type { NewGirl } from '@/lib/queries';

interface Props {
  girls: NewGirl[];
  labels: { badge: string; sub: string; linkText: string; yo: string; bust: string };
  locale: string;
}

export default function FeaturedNewCarousel({ girls, labels }: Props) {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (girls.length <= 1) return;
    const timer = setInterval(() => {
      setVisible(false);
      setTimeout(() => {
        setIndex(prev => (prev + 1) % girls.length);
        setVisible(true);
      }, 300);
    }, 10000);
    return () => clearInterval(timer);
  }, [girls.length]);

  const girl = girls[index];

  return (
    <div className="featured-new">
      <Link
        href={{ pathname: '/profil/[slug]', params: { slug: girl.slug } }}
        className={`featured-card${visible ? ' featured-card--visible' : ''}`}
      >
        <div className="featured-photo-wrap">
          <img
            src={photoUrl(girl.primaryPhoto, 120)}
            className="featured-photo"
            alt={girl.name}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            sizes="(max-width: 768px) 50vw, 280px"
          />
          <span className="featured-new-badge">{labels.badge}</span>
        </div>
        <div className="featured-info">
          <div className="featured-name">{girl.name}</div>
          <div className="featured-meta">
            {girl.age} {labels.yo}
            {girl.height ? <><span className="sep">•</span>{girl.height} cm</> : null}
            {girl.weight ? <><span className="sep">•</span>{girl.weight} kg</> : null}
            {girl.bust ? <><span className="sep">•</span>{labels.bust} {girl.bust}</> : null}
          </div>
          <div className="featured-desc">{labels.sub}</div>
          <span className="featured-link">{labels.linkText} →</span>
        </div>
      </Link>
      {girls.length > 1 && (
        <div className="featured-dots">
          {girls.map((_, i) => (
            <button
              key={i}
              className={`featured-dot${i === index ? ' active' : ''}`}
              onClick={(e) => { e.preventDefault(); setVisible(false); setTimeout(() => { setIndex(i); setVisible(true); }, 300); }}
              aria-label={`Show ${girls[i].name}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
