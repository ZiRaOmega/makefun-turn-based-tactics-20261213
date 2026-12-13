// Headless Chromium CDP screenshot capture tool (Node 22 stdlib + built-in WebSocket, no npm).

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const shotsSpec = JSON.parse(readFileSync(join(root, 'shots.json'), 'utf8'));
const shotsDir = join(root, 'screenshots');

const args = process.argv.slice(2);
const portArg = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 8791;
const cdpPort = args.includes('--cdp-port') ? Number(args[args.indexOf('--cdp-port') + 1]) : 9229;
const baseUrl = `http://127.0.0.1:${portArg}/`;
const MAX_BYTES = 256 * 1024;
const WIDTH = 1280;
const HEIGHT = 800;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseJpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2) break;
    offset += 2 + len;
  }
  return null;
}

async function waitForDevTools(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // Chromium still starting
    }
    await sleep(150);
  }
  throw new Error('Timed out waiting for Chromium DevTools endpoint');
}

function createCdpClient(wsUrl) {
  return new Promise((resolveClient, rejectClient) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();

    ws.addEventListener('open', () => {
      resolveClient({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej, method });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        on(event, fn) {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(fn);
        },
        close() {
          ws.close();
        },
      });
    });

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej, method } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(`CDP ${method}: ${msg.error.message}`));
        else res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) fn(msg.params);
      }
    });

    ws.addEventListener('error', (err) => rejectClient(err));
  });
}

async function run() {
  mkdirSync(shotsDir, { recursive: true });
  const profileDir = mkdtempSync(join(tmpdir(), 'cindercrest-shot-'));
  const chrome = spawn(
    'chromium',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--mute-audio',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profileDir}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let client = null;
  const errors = [];
  const report = [];

  try {
    const wsUrl = await waitForDevTools(cdpPort);
    client = await createCdpClient(wsUrl);

    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    client.on('Runtime.exceptionThrown', (params) => {
      const text = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'Uncaught exception';
      errors.push(text);
    });
    client.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        errors.push(params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });

    for (const shot of shotsSpec) {
      const url = `${baseUrl}${shot.query}`;
      await client.send('Page.navigate', { url });

      // Wait for window.__shotReady === true
      const deadline = Date.now() + 10000;
      let ready = false;
      while (Date.now() < deadline) {
        const evalRes = await client.send('Runtime.evaluate', {
          expression: 'Boolean(window.__shotReady)',
          returnByValue: true,
        });
        if (evalRes.result?.value === true) {
          ready = true;
          break;
        }
        await sleep(80);
      }
      if (!ready) throw new Error(`Shot ${shot.name} timed out waiting for window.__shotReady`);
      await sleep(120);

      // Capture JPEG, tuning quality if needed to stay safely under 256 KiB.
      let buf = null;
      let usedQuality = 88;
      for (const quality of [88, 82, 76, 70, 62]) {
        const cap = await client.send('Page.captureScreenshot', {
          format: 'jpeg',
          quality,
          clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
        });
        buf = Buffer.from(cap.data, 'base64');
        usedQuality = quality;
        if (buf.length <= MAX_BYTES) break;
      }

      if (!buf || buf.length > MAX_BYTES) {
        throw new Error(`Shot ${shot.name} exceeds 256 KiB (${buf?.length} bytes)`);
      }

      const dims = parseJpegSize(buf);
      if (!dims) throw new Error(`Shot ${shot.name} failed JPEG header check`);
      const longSide = Math.max(dims.width, dims.height);
      const shortSide = Math.min(dims.width, dims.height);
      if (longSide > 1280 || shortSide < 480) {
        throw new Error(`Shot ${shot.name} invalid dimensions ${dims.width}x${dims.height}`);
      }

      const outPath = join(shotsDir, shot.name);
      writeFileSync(outPath, buf);
      report.push({
        name: shot.name,
        width: dims.width,
        height: dims.height,
        bytes: buf.length,
        quality: usedQuality,
      });
    }

    if (errors.length > 0) {
      throw new Error(`Browser console/runtime errors during capture:\n${errors.join('\n')}`);
    }

    console.log(JSON.stringify({ ok: true, shots: report }, null, 2));
  } finally {
    if (client) client.close();
    chrome.kill('SIGTERM');
    await sleep(150);
    rmSync(profileDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
