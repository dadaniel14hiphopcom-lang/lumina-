import React, { useEffect, useRef, useState } from 'react';
import { resolvePlayableMediaUrl } from '../utils/media';

interface VideoGridThumbnailProps {
  src?: string;
  filterCss?: string;
  className?: string;
}

/**
 * Renders a lightweight video thumbnail for Explore/Profile/Search grids.
 * Defers attaching `src` and loading metadata until the tile is near the viewport
 * so large grids never saturate browser media sockets or hardware decoders.
 */
export function VideoGridThumbnail({
  src,
  filterCss,
  className = 'h-full w-full object-cover',
}: VideoGridThumbnailProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const resolvedSrc = resolvePlayableMediaUrl(src);

  useEffect(() => {
    setShouldLoad(false);
    const el = containerRef.current;
    if (!el || !resolvedSrc || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(Boolean(resolvedSrc));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px 0px', threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [resolvedSrc]);

  return (
    <div ref={containerRef} className="h-full w-full bg-zinc-900">
      <video
        src={shouldLoad && resolvedSrc ? `${resolvedSrc}${resolvedSrc.includes('#') ? '' : '#t=0.1'}` : undefined}
        muted
        playsInline
        preload={shouldLoad ? 'metadata' : 'none'}
        className={className}
        style={filterCss ? { filter: filterCss } : undefined}
      />
    </div>
  );
}
