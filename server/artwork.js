'use strict';

const https = require('node:https');
const dns = require('node:dns').promises;
const net = require('node:net');
const { LOGO, https: valid } = require('./public/core');

function isPublicIPv4(ip) {
  if (net.isIP(ip) !== 4) return false;

  const [a, b, c] = ip.split('.').map(Number);

  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

async function request(raw, image = false, redirects = 3) {
  const url = new URL(raw);

  if (url.protocol !== 'https:' || url.username || url.password ||
      (url.port && url.port !== '443')) {
    throw new Error('URL interdite');
  }

  const host = url.hostname;
  if (host === 'localhost' || host.endsWith('.local')) {
    throw new Error('Réseau privé interdit');
  }

  const records = await dns.lookup(host, { family: 4, all: true });

  if (!records.length || records.some(r => !isPublicIPv4(r.address))) {
    throw new Error('Adresse réseau non publique');
  }

  const address = records[0].address;

  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      family: 4,
      agent: false,
      lookup: (_host, options, callback) => {
        if (options.all) callback(null, [{ address, family: 4 }]);
        else callback(null, address, 4);
      },
      headers: {
        'User-Agent': 'MiawRPC/1.0',
        Accept: image ? 'image/*' : 'application/json'
      },
      signal: AbortSignal.timeout(5000)
    }, res => {
      const status = res.statusCode || 0;

      if ([301, 302, 303, 307, 308].includes(status) &&
          redirects > 0 && res.headers.location) {
        res.destroy();
        try {
          const next = new URL(res.headers.location, url).href;
          resolve(request(next, image, redirects - 1));
        } catch (error) {
          reject(error);
        }
        return;
      }

      if (status !== 200 && status !== 206) {
        res.destroy();
        reject(new Error('HTTP ' + status));
        return;
      }

      const type = String(res.headers['content-type'] || '').toLowerCase();

      if (image) {
        if (!/^image\/(jpeg|jpg|png|webp|gif|avif)(;|$)/.test(type)) {
          res.destroy();
          reject(new Error('Format image invalide'));
          return;
        }

        res.once('data', chunk => {
          const head = chunk.subarray(0, 100).toString().trim().toLowerCase();
          res.destroy();
          if (head.startsWith('<')) reject(new Error('Réponse HTML'));
          else resolve(true);
        });

        res.once('end', () => reject(new Error('Image vide')));
        res.on('error', reject);
        return;
      }

      let size = 0;
      const chunks = [];

      res.on('data', chunk => {
        size += chunk.length;
        if (size > 1500000) {
          res.destroy();
          reject(new Error('Réponse trop volumineuse'));
        } else chunks.push(chunk);
      });

      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (error) {
          reject(error);
        }
      });

      res.on('error', reject);
    });

    req.on('error', reject);
  });
}

function cached(map, key, fn, ttl) {
  const old = map.get(key);
  if (old && old.until > Date.now()) return old.value;

  if (map.size >= 500) map.delete(map.keys().next().value);

  const value = Promise.resolve().then(fn).catch(() => '');
  map.set(key, { until: Date.now() + ttl, value });
  return value;
}

class Artwork {
  constructor(fetcher = request) {
    this.fetcher = fetcher;
    this.images = new Map();
    this.searches = new Map();
  }

  check(raw) {
    const url = valid(raw);

    if (!url || /\.svg(?:[?#]|$)/i.test(url)) return Promise.resolve('');

    return cached(this.images, url, async () => {
      await this.fetcher(url, true);
      return url;
    }, 900000);
  }

  async search(media) {
    const term = [media.title, media.artist].filter(Boolean).join(' ');
    const key = media.mediaType + ':' + term;

    return cached(this.searches, key, async () => {
      if (media.mediaType === 'series') {
        try {
          const result = await this.fetcher(
            'https://api.tvmaze.com/singlesearch/shows?q=' +
            encodeURIComponent(media.title)
          );

          const url = await this.check(result.image?.original || result.image?.medium);
          if (url) return url;
        } catch {}
      }

      const entity = media.mediaType === 'music' ? 'song' :
        media.mediaType === 'film' ? 'movie' : 'tvShow';

      const query = new URLSearchParams({
        term, entity, limit: '1', country: 'FR'
      });

      const result = await this.fetcher(
        'https://itunes.apple.com/search?' + query
      );

      const artwork = result.results?.[0]?.artworkUrl100 || '';

      return this.check(artwork.replace(/100x100bb/i, '600x600bb'));
    }, 3600000);
  }

  async resolve(media, lookup = true) {
    const direct = media.artwork !== LOGO
      ? await this.check(media.artwork)
      : '';

    if (direct) return direct;
    if (lookup) return (await this.search(media)) || LOGO;
    return LOGO;
  }
}

module.exports = { Artwork, isPublicIPv4 };