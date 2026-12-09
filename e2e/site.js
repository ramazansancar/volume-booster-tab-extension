const http = require('node:http');
const { once } = require('node:events');
const { randomInt } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const dist = path.resolve(__dirname, '../dist');
const player = `<!doctype html><title>Local audio player</title>
<audio src="/tone.wav" loop muted preload="auto"></audio>
<button onclick="document.querySelector('audio').play()">Play</button>`;

function makeTone() {
  const rate = 16000;
  const bytes = rate * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write('RIFF');
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(bytes, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(bytes, 40);
  for (let i = 0; i < rate; i++)
    wav.writeInt16LE(Math.round(1000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return wav;
}

async function startSite(target) {
  const tone = makeTone();
  const root = path.join(dist, target);
  const mime = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.json': 'application/json',
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost').pathname;
    if (url === '/player') {
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(player);
    } else if (url === '/protected') {
      res
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end(
          '<!doctype html><title>Clear Key player</title><audio loop muted></audio><button onclick="document.querySelector(\'audio\').play()">Play</button>',
        );
    } else if (url === '/tone.wav' || url === '/clearkey.webm') {
      const encrypted = url === '/clearkey.webm';
      const media = encrypted ? fs.readFileSync(path.join(__dirname, 'media/clearkey.webm')) : tone;
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      const from = range ? Number(range[1]) : 0;
      const to = Math.min(Number(range?.[2] || media.length - 1), media.length - 1);
      if (from > to) return res.writeHead(416).end();
      const headers = {
        'Content-Type': encrypted ? 'audio/webm' : 'audio/wav',
        'Accept-Ranges': 'bytes',
        'Content-Length': to - from + 1,
      };
      if (range) headers['Content-Range'] = 'bytes ' + from + '-' + to + '/' + media.length;
      res.writeHead(range ? 206 : 200, headers).end(media.subarray(from, to + 1));
    } else if (
      /^\/(options\/(index\.html|options\.(css|js))|popup\/(index\.html|popup\.(css|js))|_locales\/[a-zA-Z_]+\/messages\.json)$/.test(
        url,
      )
    ) {
      const file = path.join(root, url);
      fs.readFile(file, (error, bytes) => {
        if (error) return res.writeHead(404).end();
        res.writeHead(200, { 'Content-Type': mime[path.extname(file)] }).end(bytes);
      });
    } else {
      res.writeHead(404).end();
    }
  });
  // Some Windows hosts allocate low ephemeral ports, including ports such
  // as 1720 that browsers refuse. Bind directly within the high dynamic range.
  for (let attempt = 1; ; attempt++) {
    const listening = once(server, 'listening');
    server.listen(randomInt(49152, 65536), '127.0.0.1');
    try {
      await listening;
      break;
    } catch (error) {
      if (attempt === 10 || !['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
    }
  }
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

module.exports = { dist, startSite };
