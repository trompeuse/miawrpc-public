'use strict';

(() => {
  if (window !== window.top) {
    if (globalThis.__miawFrame) return;
    globalThis.__miawFrame = true;

    function sendTiming() {
      const video = Array.from(document.querySelectorAll('video'))
        .sort((a, b) => Number(a.paused) - Number(b.paused))[0];

      const timing = video ? {
        currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        paused: video.paused || video.ended
      } : null;

      chrome.runtime.sendMessage({ type: 'frame', timing }).catch(() => {});
    }

    setInterval(sendTiming, 1500);
    document.addEventListener('pause', sendTiming, true);
    document.addEventListener('playing', sendTiming, true);
    sendTiming();
    return;
  }

  if (globalThis.__miawContent) return;
  globalThis.__miawContent = true;

  const X = globalThis.MiawExtract;
  let last = '';
  let lastSent = 0;
  let timer = null;
  let lastURL = '';
  let lastMusicURL = '';
  let previousMusic = null;

  function best(selector) {
    return Array.from(document.querySelectorAll(selector))
      .filter(el => el.currentSrc || el.src || el.readyState > 0)
      .sort((a, b) =>
        Number(a.paused) - Number(b.paused) ||
        Number(b.currentTime > 0) - Number(a.currentTime > 0) ||
        b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight
      )[0];
  }

  function timing(el) {
    return {
      playing: Boolean(el && !el.paused && !el.ended),
      currentTime: Number.isFinite(el?.currentTime) ? el.currentTime : 0,
      duration: Number.isFinite(el?.duration) ? el.duration : 0
    };
  }

  function getMedia(route, el, metadata) {
    const music = route.mediaType === 'music';

    const title = X.title(document, route, metadata);

    if (!title || /^miaw(?:\.tv| tv| music)?$/i.test(title)) return null;

    const artist = music ? metadata?.artist || X.text(document, [
      '[data-track-artist]',
      '[data-testid="track-artist"]',
      '[class*="player" i] [class*="artist" i]',
      '[class*="now-playing" i] [class*="artist" i]',
      'footer [class*="artist" i]'
    ]) : '';

    const album = music ? metadata?.album || X.text(document, [
      '[data-album-title]',
      '[class*="album" i] h1'
    ]) : '';

    const year = X.text(document, [
      '[data-year]',
      '[class*="release-date" i]',
      'time'
    ]).match(/\b(?:19|20)\d{2}\b/)?.[0] || '';

    const rawURL = music ? lastMusicURL || 'https://miaw.tv/musique' :
      location.origin + location.pathname;

    return {
      mediaType: route.mediaType,
      title,
      artist,
      album,
      year,
      season: route.season || '',
      episode: route.episode || '',
      url: rawURL,
      artwork: X.artwork(document, metadata, route, location.href),
      ...timing(el)
    };
  }

  function scan(force = false) {
    try {
      if (!chrome.runtime?.id) return;

      const route = X.classify(location.href);
      const audio = best('audio');
      const video = best('video');
      const metadata = navigator.mediaSession?.metadata;

      const musicPage = route?.mediaType === 'music';
      if (musicPage) lastMusicURL = location.origin + location.pathname;

      const videoPlaying = video && !video.paused;
      const audioPlaying = audio && !audio.paused;

      let music = null;
      let visual = null;

      if (audio || (musicPage && metadata?.title)) {
        const audioMetadata = videoPlaying && !audioPlaying ? null : metadata;

        if (!musicPage && !audioMetadata?.title && previousMusic) {
          music = { ...previousMusic, ...timing(audio) };
        } else if (musicPage || audioMetadata?.title || previousMusic) {
          music = getMedia({ mediaType: 'music' }, audio, audioMetadata);
        }

        if (music) previousMusic = music;
      }

      if (route && !musicPage) {
        visual = getMedia(
          route,
          video,
          audioPlaying && !videoPlaying ? null : metadata
        );
      }

      const payload = {
        type: 'page',
        music,
        visual,
        hasVideo: Boolean(video),
        hasFrames: Boolean(document.querySelector('iframe'))
      };

      const hash = JSON.stringify(payload);
      const now = Date.now();

      if (!force && hash === last && now - lastSent < 10000) return;

      last = hash;
      lastSent = now;
      lastURL = location.href;

      chrome.runtime.sendMessage(payload).catch(() => {});
    } catch {}
  }

  function schedule() {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      scan();
    }, 400);
  }

  for (const event of [
    'playing', 'play', 'pause', 'ended', 'seeked',
    'loadedmetadata', 'durationchange', 'emptied'
  ]) {
    document.addEventListener(event, () => scan(true), true);
  }

  window.addEventListener('popstate', () => scan(true));
  window.addEventListener('pageshow', () => scan(true));

  window.addEventListener('pagehide', () => {
    try {
      chrome.runtime.sendMessage({ type: 'leave' }).catch(() => {});
    } catch {}
  });

  chrome.runtime.onMessage.addListener(message => {
    if (message.type === 'refresh') scan(true);
  });

  const observer = new MutationObserver(schedule);

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'poster', 'data-src']
  });

  setInterval(() => scan(location.href !== lastURL), 1500);
  scan(true);
})();