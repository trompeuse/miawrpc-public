'use strict';

const pages = new Map();
const frames = new Map();

let socket;
let retry;
let delay = 1000;

function isMiaw(raw) {
  try {
    return new URL(raw).origin === 'https://miaw.tv';
  } catch {
    return false;
  }
}

function send() {
  if (socket?.readyState !== WebSocket.OPEN) return;

  const items = [];
  const now = Date.now();

  for (const [tabId, page] of pages) {
    if (!page) continue;

    if (page.music) {
      items.push({ id: tabId + ':music', media: page.music });
    }

    if (page.visual) {
      const media = { ...page.visual };

      const candidates = [...(frames.get(tabId)?.values() || [])]
        .filter(f => now - f.at < 65000)
        .sort((a, b) =>
          Number(a.paused) - Number(b.paused) ||
          b.duration - a.duration || b.at - a.at
        );

      const frame = candidates[0];

      if (frame && (!page.hasVideo || !media.playing)) {
        media.currentTime = frame.currentTime;
        media.duration = frame.duration;
        media.playing = !frame.paused;
      }

      if (page.hasVideo || frame || media.duration > 0) {
        items.push({ id: tabId + ':visual', media });
      }
    }
  }

  socket.send(JSON.stringify({
    type: 'snapshot',
    tabs: pages.size,
    items
  }));
}

function connect() {
  if (socket && [WebSocket.OPEN, WebSocket.CONNECTING].includes(socket.readyState)) {
    return;
  }

  clearTimeout(retry);
  const current = new WebSocket('ws://127.0.0.1:8765/');
  socket = current;

  current.onopen = () => {
    delay = 1000;
    send();
    refresh();
  };

  current.onerror = () => current.close();

  current.onclose = () => {
    if (socket !== current) return;
    retry = setTimeout(connect, delay);
    delay = Math.min(15000, delay * 2);
  };
}

async function frameOrigins(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!isMiaw(tab.url)) return [];

  const all = await chrome.webNavigation.getAllFrames({ tabId });

  return [...new Set((all || []).flatMap(frame => {
    try {
      const u = new URL(frame.url);
      if (!frame.frameId || u.protocol !== 'https:' || isMiaw(frame.url)) return [];
      return [u.origin + '/*'];
    } catch {
      return [];
    }
  }))];
}

async function injectFrames(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!isMiaw(tab.url)) return;

    const all = await chrome.webNavigation.getAllFrames({ tabId });

    for (const frame of all || []) {
      if (!frame.frameId || isMiaw(frame.url)) continue;

      let u;
      try { u = new URL(frame.url); } catch { continue; }
      if (u.protocol !== 'https:') continue;

      const granted = await chrome.permissions.contains({
        origins: [u.origin + '/*']
      });

      if (!granted) continue;

      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frame.frameId] },
        files: ['frame.js']
      }).catch(() => {});
    }
  } catch {}
}

async function refresh() {
  const tabs = await chrome.tabs.query({ url: 'https://miaw.tv/*' });

  const ids = new Set(tabs.map(t => t.id));

  for (const id of pages.keys()) {
    if (!ids.has(id)) {
      pages.delete(id);
      frames.delete(id);
    }
  }

  for (const tab of tabs) {
    if (!pages.has(tab.id)) pages.set(tab.id, null);

    chrome.tabs.sendMessage(tab.id, { type: 'refresh' }).catch(async () => {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['extract.js', 'content.js']
        });
      } catch {}
    });

    injectFrames(tab.id);
  }

  send();
}

chrome.runtime.onMessage.addListener((m, sender, respond) => {
  if (m.type === 'origins' && !sender.tab) {
    frameOrigins(m.tabId).then(respond).catch(() => respond([]));
    return true;
  }

  if (m.type === 'inject' && !sender.tab) {
    injectFrames(m.tabId).then(() => respond(true));
    return true;
  }

  const tabId = sender.tab?.id;
  if (tabId === undefined || !isMiaw(sender.tab?.url)) return;

  if (m.type === 'page' && sender.frameId === 0 && isMiaw(sender.url)) {
    const old = pages.get(tabId);
    pages.set(tabId, m);

    if (m.hasFrames && !old?.hasFrames) injectFrames(tabId);
    send();
  }

  if (m.type === 'frame' && sender.frameId > 0) {
    if (!frames.has(tabId)) frames.set(tabId, new Map());

    const entries = frames.get(tabId);

    if (!m.timing) entries.delete(sender.frameId);
    else entries.set(sender.frameId, { ...m.timing, at: Date.now() });

    send();
  }

  if (m.type === 'leave' && sender.frameId === 0) {
    pages.delete(tabId);
    frames.delete(tabId);
    send();
  }

  connect();
});

chrome.tabs.onRemoved.addListener(tabId => {
  pages.delete(tabId);
  frames.delete(tabId);
  send();
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url && !isMiaw(change.url)) {
    pages.delete(tabId);
    frames.delete(tabId);
    send();
  }
});

chrome.webNavigation.onCommitted.addListener(details => {
  if (details.frameId === 0) {
    frames.delete(details.tabId);
    if (!isMiaw(details.url)) {
      pages.delete(details.tabId);
      send();
    }
  } else {
    frames.get(details.tabId)?.delete(details.frameId);
    if (pages.has(details.tabId)) injectFrames(details.tabId);
  }
});

chrome.webNavigation.onHistoryStateUpdated.addListener(details => {
  if (details.frameId === 0 && isMiaw(details.url)) {
    chrome.tabs.sendMessage(details.tabId, { type: 'refresh' }).catch(() => {});
    injectFrames(details.tabId);
  }
});

chrome.alarms.create('miawrpc-reconnect', { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener(() => {
  connect();
  refresh();
});

chrome.runtime.onInstalled.addListener(refresh);
chrome.runtime.onStartup.addListener(refresh);

setInterval(() => {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'ping' }));
  } else connect();
}, 20000);

connect();
refresh();