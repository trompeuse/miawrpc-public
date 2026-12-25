'use strict';

const $ = id => document.getElementById(id);

let origins = [];
let tabId;

$('config').onclick = () => {
  chrome.tabs.create({ url: 'http://127.0.0.1:8766/' });
};

$('allow').onclick = async () => {
  try {
    const ok = await chrome.permissions.request({ origins });

    if (ok) {
      await chrome.runtime.sendMessage({ type: 'inject', tabId });
      $('allow').textContent = 'Lecteurs autorisés';
      $('allow').disabled = true;
    }
  } catch (e) {
    $('status').textContent = e.message;
  }
};

(async () => {
  try {
    const r = await fetch('http://127.0.0.1:8766/api/health');
    const data = await r.json();
    $('status').textContent = data.app === 'MiawRPC'
      ? '● Daemon connecté' : 'Daemon non reconnu';
  } catch {
    $('status').textContent = 'Daemon arrêté. Lance Config-MiawRPC.bat.';
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id;

  if (!tabId) return;

  const list = await chrome.runtime.sendMessage({ type: 'origins', tabId });

  for (const origin of list || []) {
    if (!await chrome.permissions.contains({ origins: [origin] })) {
      origins.push(origin);
    }
  }

  $('domains').textContent = origins.length
    ? origins.join('\n')
    : 'Aucun nouveau domaine à autoriser.';

  $('allow').disabled = !origins.length;
})();