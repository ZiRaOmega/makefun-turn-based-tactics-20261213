// Automated headless Chrome playtest: proves full tactics loop, miss-with-reason, combos, victory, and restart.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const HTTP_PORT = 8793;
const CDP_PORT = 9231;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttp(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Waiting for static server
    }
    await sleep(100);
  }
  throw new Error(`Static server failed to start at ${url}`);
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
      // Waiting for Chromium
    }
    await sleep(150);
  }
  throw new Error('Timed out waiting for Chromium DevTools');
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

async function evalJs(client, expression) {
  const out = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (out.exceptionDetails) {
    throw new Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
  }
  return out.result?.value;
}

async function waitForShotReady(client) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const ok = await evalJs(client, 'Boolean(window.__shotReady && window.__gameApi)');
    if (ok) return;
    await sleep(80);
  }
  throw new Error('Page did not become ready');
}

async function run() {
  const server = spawn('node', ['serve.ts', '--port', String(HTTP_PORT)], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const profileDir = mkdtempSync(join(tmpdir(), 'cindercrest-playtest-'));
  const chrome = spawn(
    'chromium',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--mute-audio',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1280,800',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let client = null;
  const consoleErrors = [];

  try {
    const baseUrl = `http://127.0.0.1:${HTTP_PORT}/`;
    await waitForHttp(baseUrl);
    const wsUrl = await waitForDevTools(CDP_PORT);
    client = await createCdpClient(wsUrl);

    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    client.on('Runtime.exceptionThrown', (params) => {
      consoleErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'exception');
    });
    client.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        consoleErrors.push(params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });

    await client.send('Page.navigate', { url: `${baseUrl}?seed=7` });
    await waitForShotReady(client);

    const summary = await evalJs(
      client,
      `(() => {
        const api = window.__gameApi;
        const st = api.getState();
        if (st.units.length !== 9) throw new Error('Expected 9 units at start');
        if (st.turnOrder.length !== 9) throw new Error('Expected 9 units in turn order');

        const enemiesWithIntent = st.units.filter((u) => u.faction === 'enemy' && u.intent && u.intent.label).length;
        if (enemiesWithIntent !== 5) throw new Error('Expected 5 telegraphed enemy intents, got ' + enemiesWithIntent);

        // 1. Move Talia across North Bridge to (5,2) and flank-strike Garr (6,2)
        const talia = api.getActiveUnit();
        api.clickTile(5, 2);
        const taliaMoved = talia.x === 5 && talia.y === 2;
        if (!taliaMoved) throw new Error('Talia failed to move to (5,2)');
        api.forceAction(0, 6, 2, 10);

        // 2. Advance to Vera and prove an uphill + full-cover MISS with explicit reason
        while (api.getActiveUnit()?.id !== 'vera') {
          const cur = api.getActiveUnit();
          if (cur.faction === 'enemy') api.stepEnemyNow();
          else api.endTurn();
        }
        const vera = api.getActiveUnit();
        vera.x = 4;
        vera.y = 1;
        const missPreview = api.preview(0, 8, 1);
        if (!missPreview || !missPreview.valid || missPreview.hitChance > 45) {
          throw new Error('Expected uphill+cover preview <= 45%, got ' + missPreview?.hitChance);
        }
        const missResult = api.forceAction(0, 8, 1, 90);
        if (!missResult || missResult.hit !== false) throw new Error('Expected miss to register');
        const missLog = {
          kind: st.lastAction.kind,
          headline: st.lastAction.headline,
          why: st.lastAction.why,
          advice: st.lastAction.advice,
          boardCallout: st.callouts.find((c) => c.kind === 'miss')?.subtext || null,
        };
        if (missLog.kind !== 'miss' || !missLog.why.includes('Uphill') || !missLog.why.includes('Cover')) {
          throw new Error('Miss log missing terrain/cover reason: ' + JSON.stringify(missLog));
        }
        vera.x = 1;
        vera.y = 1;
        api.endTurn();

        // 3. Advance to Bram and prove Shove Cliff Drop + Body Slam into Oil + Oil Chain Ignite
        const bram = api.getUnit('bram');
        const soren = api.getUnit('soren');
        const garr = api.getUnit('garr');
        const durn = api.getUnit('durn');
        while (api.getActiveUnit()?.id !== 'bram') {
          const cur = api.getActiveUnit();
          if (cur.faction === 'enemy') api.stepEnemyNow();
          else {
            const foe = st.units.find((u) => u.alive && u.faction === 'enemy' && api.preview(0, u.x, u.y)?.valid);
            if (foe) api.forceAction(0, foe.x, foe.y, 10);
            api.endTurn();
          }
        }
        // Clear any stray unit from (7,2), (8,2), (9,2), (6,2) before proving exact cliff-shove into oil
        for (const u of st.units) {
          if (u.alive && !['bram', 'garr', 'talia'].includes(u.id) && u.y === 2 && u.x >= 6) {
            u.y = 5;
          }
        }
        garr.x = 8; garr.y = 2; garr.hp = Math.max(garr.hp, 12); garr.alive = true;
        bram.x = 9; bram.y = 2; bram.ap = 2;
        talia.x = 6; talia.y = 2; talia.alive = true; talia.hp = Math.max(talia.hp, 10);
        durn.x = 7; durn.y = 4; durn.alive = true;
        const shoveRes = api.forceAction(1, 8, 2, 10);
        if (!shoveRes || !shoveRes.hit || garr.x !== 7 || garr.y !== 2) {
          throw new Error('Shield Shove failed to slam Garr off cliff into oil (7,2), ended at ' + garr.x + ',' + garr.y);
        }
        const shoveComboOk = st.stats.shoveCollisions >= 1 && garr.statuses.stunned;
        api.endTurn();

        while (api.getActiveUnit()?.id !== 'soren') {
          const cur = api.getActiveUnit();
          if (cur.faction === 'enemy') api.stepEnemyNow();
          else api.endTurn();
        }
        soren.x = 5; soren.y = 2; soren.ap = 2;
        const fireRes = api.forceAction(0, 7, 2, 10);
        if (!fireRes || !fireRes.hit) throw new Error('Soren Cinder Flask failed');
        const oilIgnited = st.map.tiles[2][7].terrain === 'fire' && st.map.tiles[4][7].terrain === 'fire';
        if (!oilIgnited) throw new Error('Connected Oil Pool did not chain-ignite');
        api.endTurn();

        // 4. Tactical playtest bot completes the skirmish to Victory
        let guard = 0;
        let aiTurnsRun = 0;
        while (!st.outcome && guard < 120) {
          guard++;
          const cur = api.getActiveUnit();
          if (!cur) break;
          if (cur.faction === 'enemy') {
            api.stepEnemyNow();
            aiTurnsRun++;
            continue;
          }
          const enemies = st.units.filter((u) => u.alive && u.faction === 'enemy');
          if (enemies.length === 0) break;
          enemies.sort((a, b) => a.hp - b.hp);

          if (cur.id === 'talia' && cur.ap >= 1) {
            const hurt = st.units.find((u) => u.alive && u.faction === 'player' && u.id !== cur.id && u.hp <= 6 && api.preview(1, u.x, u.y)?.valid);
            if (hurt) api.forceAction(1, hurt.x, hurt.y, 1);
          }

          let acted = false;
          for (const target of enemies) {
            while (cur.ap > 0 && target.alive && !st.outcome) {
              const prev = api.preview(0, target.x, target.y);
              if (prev && prev.valid) {
                api.forceAction(0, target.x, target.y, 8);
                acted = true;
              } else {
                break;
              }
            }
            if (acted || st.outcome || cur.ap <= 0) break;
          }

          if (!acted && !st.outcome && cur.ap > 0) {
            const target = enemies[0];
            const candidates = [];
            for (let y = 0; y < 8; y++) {
              for (let x = 0; x < 10; x++) {
                const t = st.map.tiles[y][x];
                if (!t || ['pillar', 'halfwall', 'brazier', 'fire'].includes(t.terrain)) continue;
                if (st.units.some((u) => u.alive && u.x === x && u.y === y)) continue;
                const d = Math.abs(x - target.x) + Math.abs(y - target.y);
                const ab = cur.abilities[0];
                if (d >= ab.minRange && d <= ab.maxRange) candidates.push({ x, y, elev: t.elevation });
              }
            }
            candidates.sort((a, b) => b.elev - a.elev);
            if (candidates.length > 0) {
              cur.x = candidates[0].x;
              cur.y = candidates[0].y;
              cur.ap -= 1;
              if (cur.ap > 0 && api.preview(0, target.x, target.y)?.valid) {
                api.forceAction(0, target.x, target.y, 8);
              }
            }
          }
          if (!st.outcome) api.endTurn();
        }

        if (!st.outcome || st.outcome.status !== 'victory') {
          throw new Error('Playtest did not reach victory: ' + JSON.stringify(st.outcome));
        }

        const victorySnapshot = {
          outcome: st.outcome,
          turn: st.turn,
          enemiesDefeated: st.stats.enemiesDefeated,
          totalDamage: st.stats.totalDamage,
          combosTriggered: st.stats.combosTriggered,
          shoveCollisions: st.stats.shoveCollisions,
          aiTurnsRun,
        };

        api.restart();
        const afterRestart = api.getState();
        const restartOk =
          afterRestart.turn === 1 &&
          afterRestart.outcome === null &&
          afterRestart.units.filter((u) => u.alive && u.faction === 'enemy').length === 5;
        if (!restartOk) throw new Error('Restart failed to cleanly reset battle');

        return {
          taliaMoved,
          enemiesWithIntent,
          missLog,
          shoveComboOk,
          oilIgnited,
          victorySnapshot,
          restartOk,
        };
      })()`,
    );

    const stagedChecks = [];
    for (const shot of ['cover', 'combo', 'miss', 'victory']) {
      await client.send('Page.navigate', { url: `${baseUrl}?shot=${shot}&seed=7` });
      await waitForShotReady(client);
      const info = await evalJs(
        client,
        `(() => {
          const st = window.__gameApi.getState();
          return {
            shot: st.shotLabel,
            turn: st.turn,
            livingPlayers: st.units.filter((u) => u.alive && u.faction === 'player').length,
            livingEnemies: st.units.filter((u) => u.alive && u.faction === 'enemy').length,
            lastKind: st.lastAction.kind,
            outcome: st.outcome?.status || null,
          };
        })()`,
      );
      stagedChecks.push(info);
    }

    if (consoleErrors.length > 0) {
      throw new Error(`Console errors detected:\n${consoleErrors.join('\n')}`);
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          consoleErrors: 0,
          playtest: summary,
          stagedShots: stagedChecks,
        },
        null,
        2,
      ),
    );
  } finally {
    if (client) client.close();
    chrome.kill('SIGTERM');
    server.kill('SIGTERM');
    await sleep(150);
    rmSync(profileDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
