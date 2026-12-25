'use strict';

(function (root) {
  const LOGO = 'https://yt3.googleusercontent.com/4ndnzt37ySEAe2jy9wfxsSPzN9QalTXmJuDw_f09ikxMI1oskfZ4cPn2MUEhQOEA1WBKD9NAAQ=s160-c-k-c0x00ffffff-no-rj';

  function classify(raw) {
    const u = new URL(raw);
    if (u.origin !== 'https://miaw.tv') return null;
    const p = u.pathname;

    const series = p.match(
      /^\/series\/([^/]+)\/episode\/([^/]+)\/saison\/([^/]+)/i
    );

    if (series) {
      return {
        mediaType: 'series',
        slug: series[1],
        episode: series[2],
        season: series[3]
      };
    }

    const seriesPage = p.match(/^\/series\/([^/]+)\/?$/i);

    if (seriesPage) {
      const pageText = root.document?.body?.innerText ?? '';
      const currentEpisode = pageText.match(
        /\bS\s*(\d+)\s*[·•]\s*[ÉE]\s*(\d+)\b/iu
      );

      return {
        mediaType: 'series',
        slug: seriesPage[1],
        episode: currentEpisode?.[2] ?? '',
        season: currentEpisode?.[1] ?? ''
      };
    }

    const film = p.match(/^\/film\/([^/]+)/i);

    if (film) return { mediaType: 'film', slug: film[1] };
    if (/^\/musique(?:\/|$)/i.test(p)) return { mediaType: 'music' };
    return null;
  }

  function absolute(raw, base) {
    if (!raw || typeof raw !== 'string') return '';

    try {
      const url = new URL(raw.trim(), base);

      if (url.protocol !== 'https:' || url.href.length > 256 ||
          url.username || url.password ||
          /(?:\.svg(?:[?#]|$)|placeholder|tracking|pixel\.|spacer\.|favicon|doubleclick)/i.test(url.href)) {
        return '';
      }

      return url.href;
    } catch {
      return '';
    }
  }

  function text(doc, selectors) {
    for (const selector of selectors) {
      const el = doc.querySelector(selector);
      const value = (el?.content || el?.textContent || '').trim();
      if (value) return value;
    }
    return '';
  }

  function titleFromSlug(slug) {
    try {
      return decodeURIComponent(slug || '').replace(/-/g, ' ')
        .replace(/\b\p{L}/gu, c => c.toUpperCase());
    } catch {
      return '';
    }
  }

  function title(doc, route, metadata) {
    const music = route.mediaType === 'music';

    const playerTitle = text(doc, [
      '[data-track-title]',
      '[data-testid="track-title"]',
      '[class*="player" i] [class*="title" i]',
      '[class*="now-playing" i] [class*="title" i]',
      'footer [class*="title" i]'
    ]);

    const heading = text(doc, [
      '[data-media-title]',
      'main h1',
      'h1',
      'meta[property="og:title"]'
    ]);

    const result = music
      ? metadata?.title || playerTitle || heading || doc.title
      : heading || metadata?.title || titleFromSlug(route.slug) || doc.title;

    return String(result || '')
      .replace(
        route.mediaType === 'film'
          ? /^\s*miaw(?:\.tv|\s*tv)?\s*[-–—|:]\s*/i
          : /^$/,
        ''
      )
      .replace(/\s*(?:\||–|-)\s*Miaw(?:\.tv| TV| Music)?.*$/i, '')
      .trim();
  }

  const seriesPosters = (() => {
    const prefix = 'miawrpc:series-poster:v3:';
    const cache = new Map();
    const doc = root.document;

    function slugOf(pathname) {
      return /^\/series\/([a-z0-9-]+)\/?$/i.exec(pathname)?.[1].toLowerCase() ?? '';
    }

    function posterOf(image) {
      for (const source of [
        image.currentSrc,
        image.getAttribute('data-src'),
        image.getAttribute('src')
      ]) {
        if (!source) continue;

        try {
          const url = new URL(source, image.baseURI);
          if (
            url.origin === 'https://image.tmdb.org' &&
            /^\/t\/p\/[^/]+\/[^/]+\.(?:jpe?g|png|webp)$/i.test(url.pathname)
          ) {
            return url.href;
          }
        } catch {
          continue;
        }
      }

      return '';
    }

    function indexCards() {
      if (!doc || !root.location || !/^\/series\/?$/.test(root.location.pathname)) {
        return;
      }

      for (const link of doc.querySelectorAll('[data-preview-card] > a.card-link')) {
        const url = new URL(link.href, doc.baseURI);
        if (url.origin !== root.location.origin) continue;

        const slug = slugOf(url.pathname);
        const image = link.querySelector('[data-cover-poster] img, img[data-cover-poster]');
        if (!slug || !image) continue;

        const poster = posterOf(image);
        if (!poster || cache.get(slug) === poster) continue;

        cache.set(slug, poster);
        try {
          root.localStorage.setItem(prefix + slug, poster);
        } catch {
          // Le cache en mémoire reste utilisable sans stockage local.
        }
      }
    }

    if (doc && root.MutationObserver) {
      let pending = false;

      function scheduleIndex() {
        if (pending) return;
        pending = true;
        root.setTimeout(() => {
          pending = false;
          indexCards();
        }, 100);
      }

      new root.MutationObserver(scheduleIndex).observe(doc, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'srcset', 'data-src']
      });

      doc.addEventListener('load', event => {
        if (event.target?.tagName === 'IMG') scheduleIndex();
      }, true);

      doc.addEventListener('click', indexCards, true);
      indexCards();
    }

    return {
      slugOf,
      get(slug) {
        if (cache.has(slug)) return cache.get(slug);
        try {
          return root.localStorage.getItem(prefix + slug) || '';
        } catch {
          return '';
        }
      }
    };
  })();

  function artwork(doc, metadata, route, base) {
    if (route.mediaType === 'series') {
      const slug = String(route.slug ?? '').toLowerCase();

      if (slug === 'dexter-resurrection') {
        return 'https://image.tmdb.org/t/p/w500/teZOzBZhugzh7UfW6xuPp4wJ5oU.jpg';
      }

      return seriesPosters.get(slug) || LOGO;
    }

    const candidates = Array.from(metadata?.artwork || []);

    const resolution = item => Math.max(0, ...String(item.sizes || '')
      .split(/\s+/)
      .map(size => parseInt(size, 10) || 0));

    candidates.sort((a, b) => resolution(b) - resolution(a));

    for (const item of candidates) {
      if (resolution(item) && resolution(item) < 48) continue;
      const url = absolute(item.src, base);
      if (url) return url;
    }

    const music = route.mediaType === 'music';

    const selectors = music ? [
      '[class*="player" i] img',
      '[class*="now-playing" i] img',
      'footer img',
      '[class*="album" i] img',
      '[class*="cover" i]',
      'main img'
    ] : [
      'video[poster]',
      '[class*="poster" i] img',
      '[class*="poster" i]',
      '[class*="cover" i] img',
      '[class*="backdrop" i]',
      'main img'
    ];

    for (const selector of selectors) {
      const elements = Array.from(doc.querySelectorAll(selector)).slice(0, 30);

      for (const el of elements) {
        const box = el.getBoundingClientRect();
        if (box.width < 48 || box.height < 48) continue;

        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' ||
            Number(style.opacity) === 0) continue;

        if (el.naturalWidth && el.naturalWidth < 48) continue;
        if (el.naturalHeight && el.naturalHeight < 48) continue;

        const background = style.backgroundImage?.match(
          /url\(["']?([^"')]+)["']?\)/
        )?.[1];

        const raw = el.poster || el.currentSrc || el.src ||
          el.getAttribute('data-src') || background;

        const url = absolute(raw, base);

        if (url && !/(?:\/logo[.-]|\/avatar[./])/i.test(url)) return url;
      }
    }

    const canonical = doc.querySelector('meta[property="og:url"]')?.content;

    let matching = true;

    if (canonical) {
      try {
        matching = new URL(canonical, base).pathname === new URL(base).pathname;
      } catch {
        matching = false;
      }
    }

    if (matching) {
      const raw = text(doc, [
        'meta[property="og:image"]',
        'meta[name="twitter:image"]',
        'meta[property="twitter:image"]'
      ]);

      const url = absolute(raw, base);
      if (url) return url;
    }

    return LOGO;
  }

  const api = {
    LOGO, classify, absolute, text, title, artwork, titleFromSlug
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MiawExtract = api;
})(globalThis);