'use strict';

const $ = id => document.getElementById(id);
const api = '/api/';
let config = Miaw.defaults();
let presets = {};
let status = {};
let activeKind = 'music';
let socket;
let dirty = false;

function showError(message) {
  const box = $('error');
  box.textContent = message || '';
  box.hidden = !message;
}

async function request(route, body) {
  const response = await fetch(api + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-MiawRPC': '1' },
    body: JSON.stringify(body || {})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Requête refusée');
  if (data.config) config = Miaw.normalize(data.config);
  if (data.presets) presets = data.presets;
  if (data.status) status = data.status;
  dirty = false;
  renderAll();
  return data;
}

function field(label, id, value, options = {}) {
  const type = options.type || 'text';
  const full = options.full ? ' full' : '';
  let control;
  if (options.choices) {
    control = '<select id="' + id + '">' + options.choices.map(x =>
      '<option value="' + x[0] + '" ' + (String(value) === String(x[0]) ? 'selected' : '') + '>' + x[1] + '</option>'
    ).join('') + '</select>';
  } else {
    control = '<input id="' + id + '" type="' + type + '" value="' + escapeAttr(value ?? '') + '"' + (options.max ? ' maxlength="' + options.max + '"' : '') + (options.placeholder ? ' placeholder="' + escapeAttr(options.placeholder) + '"' : '') + '>';
  }
  return '<div class="field' + full + '"><label for="' + id + '">' + label + '</label>' + control + (options.help ? '<small>' + options.help + '</small>' : '') + '</div>';
}

function escapeAttr(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function renderGeneral() {
  $('general').innerHTML = '<div class="fieldGrid">' +
    field('Application ID Discord', 'clientId', config.clientId, { full: true, max: 20, placeholder: '17 à 20 chiffres', help: 'Application ID uniquement — jamais le Client Secret.' }) +
    field('Priorité de lecture', 'priority', config.priority, { choices: [['video', 'Vidéo d’abord'], ['music', 'Musique d’abord'], ['recent', 'La plus récente']] }) +
    field('Conserver une activité en pause', 'pauseMinutes', config.pauseMinutes, { type: 'number', help: 'Durée en minutes (1–10080).' }) +
    field('Image par défaut (URL HTTPS)', 'logo', config.logo, { full: true, max: 1024 }) +
    field('Image de pause (URL HTTPS)', 'pauseImage', config.pauseImage, { full: true, max: 1024 }) +
    '</div><label class="switch"><span>Rich Presence activée</span><input id="enabled" type="checkbox" ' + (config.enabled ? 'checked' : '') + '></label>' +
    '<label class="switch"><span>Recherche automatique des visuels</span><input id="lookup" type="checkbox" ' + (config.lookup ? 'checked' : '') + '></label>';
  ['clientId', 'priority', 'pauseMinutes', 'logo', 'pauseImage'].forEach(id => $(id).addEventListener('input', () => { dirty = true; readGeneral(); updatePreview(); }));
  ['clientId', 'priority', 'pauseMinutes', 'logo', 'pauseImage'].forEach(id => $(id).addEventListener('change', () => { dirty = true; readGeneral(); }));
  ['enabled', 'lookup'].forEach(id => $(id).addEventListener('change', () => { config[id] = $(id).checked; dirty = true; }));
}

function readGeneral() {
  if (!$('clientId')) return;
  config.clientId = $('clientId').value.trim();
  config.priority = $('priority').value;
  config.pauseMinutes = Number($('pauseMinutes').value) || 15;
  config.logo = $('logo').value;
  config.pauseImage = $('pauseImage').value;
}

function renderEditor() {
  document.querySelectorAll('.tabs button').forEach(button => button.classList.toggle('active', button.dataset.kind === activeKind));
  const t = config[activeKind];
  const entry = (key, label, full = false) => field(label, 't_' + key, t[key], { full, max: 512 });
  $('editor').innerHTML = '<div class="editorFields">' +
    entry('name', 'Nom de l’activité') + entry('details', 'Détail') +
    entry('state', 'État') + entry('largeText', 'Info au survol de l’image principale') +
    entry('smallImage', 'URL image secondaire (HTTPS)', true) + entry('smallText', 'Info au survol de l’image secondaire', true) +
    field('Affichage du statut', 't_display', t.display, { choices: [[0, 'Automatique'], [1, 'Nom de l’activité'], [2, 'Détail / état']] }) +
    '</div><div class="subpanel"><label class="checkline"><input id="t_smallEnabled" type="checkbox" ' + (t.smallEnabled ? 'checked' : '') + '> Afficher l’image secondaire</label><label class="checkline" style="margin-top:10px"><input id="t_pauseSuffix" type="checkbox" ' + (t.pauseSuffix ? 'checked' : '') + '> Ajouter « En pause »</label></div>' +
    '<div class="subpanel"><h3>Boutons Discord (maximum 2)</h3>' + t.buttons.slice(0, 2).map((b, i) => '<div class="buttonEdit"><input type="checkbox" id="b' + i + '_enabled" ' + (b.enabled ? 'checked' : '') + ' aria-label="Activer bouton ' + (i + 1) + '"><input id="b' + i + '_label" maxlength="32" value="' + escapeAttr(b.label) + '" placeholder="Libellé"><input id="b' + i + '_url" value="' + escapeAttr(b.url) + '" placeholder="URL HTTPS ou {url}"></div>').join('') + '</div>' +
    '<p class="help">Variables disponibles : {title}, {artist}, {album}, {season}, {episode}, {year}, {url}, {playback}, {mediaType}. Les liens doivent être HTTPS.</p>';
  ['name', 'details', 'state', 'largeText', 'smallImage', 'smallText', 'display'].forEach(key => {
    const el = $('t_' + key);
    el.addEventListener('input', () => { t[key] = key === 'display' ? Number(el.value) : el.value; dirty = true; updatePreview(); });
    el.addEventListener('change', () => { t[key] = key === 'display' ? Number(el.value) : el.value; dirty = true; });
  });
  ['smallEnabled', 'pauseSuffix'].forEach(key => $('t_' + key).addEventListener('change', e => { t[key] = e.target.checked; dirty = true; updatePreview(); }));
  t.buttons.slice(0, 2).forEach((b, i) => {
    ['enabled', 'label', 'url'].forEach(key => $( 'b' + i + '_' + key).addEventListener(key === 'enabled' ? 'change' : 'input', e => { b[key] = key === 'enabled' ? e.target.checked : e.target.value; dirty = true; updatePreview(); }));
  });
}

function renderPresets() {
  const names = Object.keys(presets || {}).sort((a, b) => a.localeCompare(b));
  $('presets').innerHTML = names.length ? '<div class="presetList">' + names.map(name => '<div class="presetItem"><span>' + escapeAttr(name) + '</span><div><button data-load="' + escapeAttr(name) + '">Charger</button><button class="danger" data-delete="' + escapeAttr(name) + '">Supprimer</button></div></div>').join('') + '</div>' : '<p class="help">Aucun profil enregistré.</p>';
  $('presets').querySelectorAll('[data-load]').forEach(b => b.onclick = () => { config = Miaw.normalize(presets[b.dataset.load]); renderAll(); dirty = true; });
  $('presets').querySelectorAll('[data-delete]').forEach(b => b.onclick = async () => { try { await request('preset', { name: b.dataset.delete, remove: true }); } catch (e) { showError(e.message); } });
}

function renderStatus() {
  const d = Boolean(status.discord);
  $('discord').textContent = d ? 'Discord connecté' : (status.error || 'Discord déconnecté');
  $('discordDot').className = d ? 'ok' : 'bad';
  $('chrome').textContent = status.extension ? 'Extension connectée · ' + (status.tabs || 0) + ' onglet(s)' : 'Extension en attente';
  $('chromeDot').className = status.extension ? 'ok' : '';
  $('daemon').textContent = socket && socket.readyState === WebSocket.OPEN ? 'Daemon actif' : 'Connexion locale…';
  $('daemonDot').className = socket && socket.readyState === WebSocket.OPEN ? 'ok' : '';
  $('toggle').textContent = status.enabled === false ? 'Activer' : 'Suspendre';
  $('startup').checked = Boolean(status.startup);
  const media = status.media;
  $('mediaTitle').textContent = media ? media.title : 'Aucune lecture détectée';
  $('mediaMeta').textContent = media ? [media.mediaType, media.artist, media.album].filter(Boolean).join(' · ') : 'Ouvre Miaw.tv dans Chrome';
  $('mediaDot').className = media ? 'ok' : '';
  $('test').textContent = status.testUntil > Date.now() ? 'Arrêter le test' : 'Tester';
}

function updatePreview() {
  const kind = activeKind;
  const sample = Miaw.sample(kind);
  const activity = Miaw.activity(sample, config);
  $('previewName').textContent = activity?.name || 'MiawRPC';
  $('previewDetails').textContent = activity?.details || 'Présence Discord';
  $('previewState').textContent = activity?.state || 'Prêt à personnaliser';
  $('previewArt').src = sample.artwork || config.logo || Miaw.LOGO;
  $('previewArt').onerror = () => { $('previewArt').src = Miaw.LOGO; };
  $('previewPause').hidden = sample.playing;
  const btns = activity?.buttons || [];
  document.querySelector('.previewButtons').innerHTML = btns.length ? btns.map(b => '<span>' + escapeAttr(b.label) + '</span>').join('') : '<span>Aucun bouton</span>';
  $('logo').src = config.logo || Miaw.LOGO;
}

function renderAll() {
  renderGeneral();
  renderEditor();
  renderPresets();
  renderStatus();
  updatePreview();
}

function connectLive() {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(scheme + '//' + location.host + '/live');
  socket.onmessage = event => {
    try { status = JSON.parse(event.data); renderStatus(); } catch {}
  };
  socket.onopen = renderStatus;
  socket.onclose = () => { renderStatus(); setTimeout(connectLive, 1800); };
  socket.onerror = () => socket.close();
}

document.querySelectorAll('.tabs button').forEach(button => button.addEventListener('click', () => { readGeneral(); activeKind = button.dataset.kind; renderEditor(); updatePreview(); }));
$('save').onclick = async () => { try { readGeneral(); await request('config', config); showError(''); } catch (e) { showError(e.message); } };
$('toggle').onclick = async () => { try { await request('toggle'); } catch (e) { showError(e.message); } };
$('clear').onclick = async () => { try { await request('clear'); } catch (e) { showError(e.message); } };
$('reconnect').onclick = async () => { try { await request('reconnect'); } catch (e) { showError(e.message); } };
$('test').onclick = async () => { try { await request(status.testUntil > Date.now() ? 'stop-test' : 'test', { kind: activeKind }); } catch (e) { showError(e.message); } };
$('startup').onchange = async () => { try { await request('startup', { enabled: $('startup').checked }); } catch (e) { showError(e.message); renderStatus(); } };
$('presetSave').onclick = async () => { try { readGeneral(); await request('preset', { name: $('presetName').value, config }); $('presetName').value = ''; } catch (e) { showError(e.message); } };
$('export').onclick = () => { readGeneral(); const blob = new Blob([JSON.stringify({ config, presets }, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'miawrpc-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  try {
    const data = JSON.parse(await $('file').files[0].text());
    config = Miaw.normalize(data.config || data);
    presets = data.presets && typeof data.presets === 'object' ? data.presets : {};
    readGeneral();
    await request('config', config);
    const importedNames = new Set(Object.keys(presets));
    for (const name of Object.keys(status.presets || {})) { if (!importedNames.has(name)) await request('preset', { name, remove: true }); }
    for (const [name, value] of Object.entries(presets)) await request('preset', { name, config: value });
    showError('');
  } catch (e) { showError('Import impossible : ' + e.message); }
  $('file').value = '';
};
$('reset').onclick = () => { if (!confirm('Réinitialiser la configuration locale ?')) return; config = Miaw.defaults(); renderAll(); dirty = true; };

(async () => {
  $('logo').src = Miaw.LOGO;
  try {
    const response = await fetch(api + 'config', { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Daemon indisponible');
    config = Miaw.normalize(data.config);
    presets = data.presets || {};
    status = data.status || {};
    renderAll();
    connectLive();
  } catch (e) { showError(e.message + ' — vérifie que MiawRPC est lancé.'); renderAll(); connectLive(); }
})();