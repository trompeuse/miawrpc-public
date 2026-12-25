'use strict';

(() => {
  if (window === window.top || globalThis.__miawFrame) return;
  globalThis.__miawFrame = true;

  let last = '';
  let lastSent = 0;

  function send() {
    const video = Array.from(document.querySelectorAll('video'))
      .sort((a, b) =>
        Number(!b.paused) - Number(!a.paused) ||
        b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight
      )[0];

    const payload = video ? {
      currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      paused: video.paused || video.ended
    } : null;

    const key = JSON.stringify(payload);

    if (key === last && Date.now() - lastSent < 10000) return;

    last = key;
    lastSent = Date.now();

    try {
      chrome.runtime.sendMessage({
        type: 'frame',
        timing: payload
      }).catch(() => {});
    } catch {}
  }

  for (const event of [
    'play', 'playing', 'pause', 'seeked',
    'loadedmetadata', 'durationchange', 'ended'
  ]) document.addEventListener(event, send, true);

  setInterval(send, 1500);
  send();
})();