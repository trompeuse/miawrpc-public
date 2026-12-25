'use strict';

(function (root) {
  const LOGO = 'https://yt3.googleusercontent.com/4ndnzt37ySEAe2jy9wfxsSPzN9QalTXmJuDw_f09ikxMI1oskfZ4cPn2MUEhQOEA1WBKD9NAAQ=s160-c-k-c0x00ffffff-no-rj';

  const kinds = ['music', 'film', 'series'];

  function template(kind) {
    const music = kind === 'music';
    return {
      name: music ? '{title} - {artist}' : '{title} sur Miaw TV',
      details: '{title}',
      state: music ? 'de {artist}' :
        kind === 'series' ? 'Saison {season} • Épisode {episode}' :
        'Film • Miaw.tv',
      largeText: music ? '{album}' : '{title}',
      smallEnabled: true,
      smallImage: '',
      smallText: '{playback} • Miaw',
      display: 0,
      pauseSuffix: true,
      buttons: [
        {
          enabled: true,
          label: music ? 'Écouter' : 'Regarder',
          url: '{url}'
        },
        {
          enabled: true,
          label: "M'ajouter en amis",
          url: 'https://miaw.tv/@pnls'
        }
      ]
    };
  }

  function defaults() {
    return {
      clientId: '',
      enabled: true,
      priority: 'video',
      keepPaused: true,
      pauseMinutes: 15,
      logo: LOGO,
      pauseImage: '',
      lookup: true,
      music: template('music'),
      film: template('film'),
      series: template('series')
    };
  }

  function normalize(value) {
    const d = defaults();
    const v = value && typeof value === 'object' ? value : {};

    function merge(base, source) {
      if (Array.isArray(base)) {
        return base.map((item, i) => merge(item, source?.[i]));
      }

      if (base && typeof base === 'object') {
        return Object.fromEntries(
          Object.keys(base).map(k => [k, merge(base[k], source?.[k])])
        );
      }

      if (typeof base !== typeof source) return base;
      if (typeof base === 'string') return source.slice(0, 1024);
      if (typeof base === 'number' && !Number.isFinite(source)) return base;
      return source;
    }

    const c = merge(d, v);
    c.clientId = c.clientId.trim();

    if (c.clientId && !/^\d{17,20}$/.test(c.clientId)) {
      throw new Error('Application ID invalide : 17 à 20 chiffres attendus.');
    }

    if (!['video', 'music', 'recent'].includes(c.priority)) {
      c.priority = 'video';
    }

    c.pauseMinutes = Math.max(1, Math.min(10080, Math.round(c.pauseMinutes)));

    for (const kind of kinds) {
      if (![0, 1, 2].includes(c[kind].display)) c[kind].display = 0;
    }

    return c;
  }

  function https(raw, max = 256) {
    try {
      if (typeof raw !== 'string' || !raw.trim()) return '';
      const u = new URL(raw);
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      if (u.href.length > max) return '';
      return u.href;
    } catch {
      return '';
    }
  }

  function clean(value, max = 128) {
    return Array.from(
      String(value ?? '').replace(/[\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ').trim()
    ).slice(0, max).join('');
  }

  function line(value) {
    const text = clean(value);
    return Array.from(text).length >= 2 ? text : undefined;
  }

  function render(text, media) {
    return String(text ?? '').replace(
      /\{(title|artist|album|season|episode|year|url|playback|mediaType)\}/g,
      (_, key) => key === 'playback'
        ? (media.playing ? 'Lecture' : 'En pause')
        : String(media[key] ?? '')
    ).trim();
  }

  function activity(media, config, now = Date.now()) {
    if (!media || !kinds.includes(media.mediaType)) return null;

    const t = config[media.mediaType];
    const music = media.mediaType === 'music';
    const fmt = text => render(text, media);
    const name = line(fmt(t.name).replace(/\s+-\s*$/, '')) ||
      line(media.title) || 'Miaw TV';

    const a = {
      type: music ? 2 : 3,
      name,
      status_display_type: t.display,
      assets: {
        large_image: https(media.artwork) || LOGO,
        large_text: line(fmt(t.largeText)) || line(media.title) || 'Miaw TV'
      }
    };

    const details = line(fmt(t.details));
    let state = fmt(t.state);

    if (music && !media.artist && t.state === 'de {artist}') state = '';

    if (!media.playing && t.pauseSuffix && !/en pause/i.test(state)) {
      state = state ? clean(state, 117) + ' • En pause' : 'En pause';
    }

    if (details) a.details = details;
    if (line(state)) a.state = line(state);

    if (t.smallEnabled) {
      a.assets.small_image =
        (!media.playing && https(config.pauseImage)) ||
        https(t.smallImage) || https(config.logo) || LOGO;

      a.assets.small_text = line(fmt(t.smallText)) || 'Miaw';
    }

    if (media.playing &&
        Number.isFinite(media.duration) &&
        media.duration > 0 &&
        Number.isFinite(media.currentTime)) {
      const position = Math.max(0, Math.min(media.duration, media.currentTime));
      const start = Math.round(now - position * 1000);
      const end = Math.round(start + media.duration * 1000);

      if (end > start) a.timestamps = { start, end };
    }

    const buttons = [];

    for (const b of t.buttons.slice(0, 2)) {
      const label = clean(fmt(b.label), 32);
      const url = https(fmt(b.url), 512);

      if (b.enabled && label && url) buttons.push({ label, url });
    }

    if (buttons.length) a.buttons = buttons;
    return a;
  }

  function identity(m) {
    if (!m) return '';
    return JSON.stringify([
      m.mediaType, m.title, m.artist, m.album, m.url,
      m.artwork, m.season, m.episode, m.year
    ]);
  }

  function changed(previous, next) {
    if (!previous || !next) return previous !== next;
    const { timestamps: a, ...old } = previous;
    const { timestamps: b, ...current } = next;

    return JSON.stringify(old) !== JSON.stringify(current) ||
      Boolean(a) !== Boolean(b) ||
      Boolean(a && b && (
        Math.abs(a.start - b.start) > 3500 ||
        Math.abs((a.end - a.start) - (b.end - b.start)) > 1000
      ));
  }

  function sample(kind = 'music') {
    const common = {
      mediaType: kind,
      playing: true,
      currentTime: 84,
      duration: 225,
      artwork: '',
      at: Date.now()
    };

    if (kind === 'music') {
      return {
        ...common,
        title: 'Hasta La Vista',
        artist: 'PNL',
        album: 'Deux frères',
        url: 'https://miaw.tv/musique/album/263232742'
      };
    }

    if (kind === 'series') {
      return {
        ...common,
        title: 'NCIS New York',
        season: '1',
        episode: '1',
        duration: 2610,
        url: 'https://miaw.tv/series/ncis-new-york/episode/1/saison/1'
      };
    }

    return {
      ...common,
      title: "Maman, j'ai raté l'avion",
      year: '1990',
      duration: 6180,
      url: 'https://miaw.tv/film/maman-jai-rate-lavion/regarder'
    };
  }

  const api = {
    LOGO, kinds, defaults, normalize, https, clean, render,
    activity, identity, changed, sample
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Miaw = api;
})(globalThis);