'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('./public/core');
const { selectMedia, sanitizeMedia } = require('./index');

test('defaults normalize and reject invalid Discord application IDs', () => {
  assert.equal(Core.normalize({}).priority, 'video');
  assert.throws(() => Core.normalize({ clientId: 'not-an-id' }), /Application ID invalide/);
  assert.equal(Core.normalize({ clientId: '12345678901234567' }).clientId, '12345678901234567');
});

test('activity renders music details and HTTPS buttons only', () => {
  const config = Core.defaults();
  config.music.buttons[1].url = 'http://example.test';
  const activity = Core.activity(Core.sample('music'), config, 100000);
  assert.equal(activity.details, 'Hasta La Vista');
  assert.match(activity.name, /PNL/);
  assert.equal(activity.buttons.length, 1);
  assert.equal(activity.timestamps.end - activity.timestamps.start, 225000);
});

test('selectMedia prefers active media and honors configured priority', () => {
  const items = [
    { mediaType: 'music', playing: true, activeAt: 1 },
    { mediaType: 'film', playing: true, activeAt: 2 }
  ];
  assert.equal(selectMedia(items, { priority: 'video', keepPaused: true }).mediaType, 'film');
  assert.equal(selectMedia(items, { priority: 'music', keepPaused: true }).mediaType, 'music');
});

test('sanitizeMedia permits only Miaw TV URLs and strips query data', () => {
  const item = { mediaType: 'film', title: ' Film ', url: 'https://miaw.tv/film/demo?token=x#frag', artwork: 'javascript:alert(1)', playing: true };
  const clean = sanitizeMedia(item);
  assert.equal(clean.url, 'https://miaw.tv/film/demo');
  assert.equal(clean.title, 'Film');
  assert.equal(clean.artwork, '');
  assert.equal(sanitizeMedia({ ...item, url: 'https://example.com/x' }), null);
});

test('template rendering tolerates missing optional values', () => {
  const media = { mediaType: 'music', title: 'Solo', artist: '', album: '', playing: false };
  const out = Core.activity(media, Core.defaults());
  assert.equal(out.details, 'Solo');
  assert.equal(out.state, 'En pause');
});