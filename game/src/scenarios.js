// Deterministic staged scenes (?shot=cover|combo|miss|victory&seed=7) driven by the real rules engine.

import { refreshAllEnemyIntents } from './ai.js';
import { checkBattleOutcome, createBattleState, executeAction, getActiveUnit, moveUnit, recordLog, startUnitTurn } from './combat.js';
import { getTile } from './map.js';
import { getUnitById } from './tactics.js';

function activateUnit(state, unitId, ap = 2) {
  const unit = getUnitById(state, unitId);
  if (!unit || !unit.alive) return null;
  state.activeUnitId = unit.id;
  startUnitTurn(state, unit, true);
  unit.ap = ap;
  const idx = state.turnOrder.indexOf(unit.id);
  if (idx > 0) {
    state.turnOrder.splice(idx, 1);
    state.turnOrder.unshift(unit.id);
  }
  return unit;
}

function stageCover(seed) {
  const state = createBattleState('sluicegate', seed);
  state.turn = 4;

  const bram = getUnitById(state, 'bram');
  const vera = getUnitById(state, 'vera');
  const soren = getUnitById(state, 'soren');
  const talia = getUnitById(state, 'talia');
  const garr = getUnitById(state, 'garr');
  const kess = getUnitById(state, 'kess');
  const durn = getUnitById(state, 'durn');
  const vex = getUnitById(state, 'vex');
  const marek = getUnitById(state, 'marek');

  activateUnit(state, 'talia', 2);
  moveUnit(state, talia, 5, 2, { silentLog: true });
  moveUnit(state, talia, 6, 3, { silentLog: true });

  activateUnit(state, 'bram', 2);
  moveUnit(state, bram, 5, 2, { silentLog: true });
  bram.ap = 2;
  executeAction(state, bram, bram.abilities[0], 6, 2, { forcedRoll: 22 });
  executeAction(state, bram, bram.abilities[2], bram.x, bram.y);

  activateUnit(state, 'soren', 2);
  moveUnit(state, soren, 4, 5, { silentLog: true });
  soren.ap = 2;
  vex.hp = 5;
  executeAction(state, soren, soren.abilities[0], 6, 5, { forcedRoll: 15 });

  const fire1 = getTile(state.map, 1, 5);
  const fire2 = getTile(state.map, 1, 6);
  if (fire1) { fire1.terrain = 'fire'; fire1.burnTurns = 2; }
  if (fire2) { fire2.terrain = 'fire'; fire2.burnTurns = 2; }

  marek.x = 7; marek.y = 5; marek.hp = 15;
  durn.x = 8; durn.y = 4; durn.hp = 9;
  kess.x = 8; kess.y = 1; kess.hp = 8;
  garr.hp = 7;
  bram.hp = 13;
  talia.hp = 10;
  soren.hp = 8;

  state.overwatchZones.push({
    unitId: soren.id,
    faction: 'player',
    centerX: 5,
    centerY: 5,
    tiles: [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 5, y: 4 },
      { x: 6, y: 4 },
    ],
    abilityId: soren.abilities[0].id,
  });

  activateUnit(state, 'vera', 2);
  vera.x = 1;
  vera.y = 1;
  state.selectedAbilityIndex = 0;
  state.hoveredTile = { x: 6, y: 2 };
  state.cursorTile = { x: 6, y: 2 };
  state.callouts = [];
  state.effects = [];

  recordLog(state, {
    kind: 'combo',
    actorName: 'Bram',
    headline: 'Bram pierced Garr (5 DMG) & raised Bulwark on North Bridge F3.',
    why: 'Talia flanks Garr from G4 while Vera commands High Ground Vantage at B2.',
    advice: 'Fire Vera’s Bolt Volley on Garr now (7 DMG · 98% · LETHAL) to shatter the north line.',
  });

  state.turnOrder = ['vera', 'garr', 'talia', 'kess', 'soren', 'durn', 'bram', 'marek'];
  state.activeUnitId = 'vera';
  refreshAllEnemyIntents(state);
  state.shotLabel = 'cover';
  return state;
}

function stageCombo(seed) {
  const state = createBattleState('sluicegate', seed);
  state.turn = 5;

  const bram = getUnitById(state, 'bram');
  const vera = getUnitById(state, 'vera');
  const soren = getUnitById(state, 'soren');
  const talia = getUnitById(state, 'talia');
  const garr = getUnitById(state, 'garr');
  const durn = getUnitById(state, 'durn');
  const vex = getUnitById(state, 'vex');
  const kess = getUnitById(state, 'kess');
  const marek = getUnitById(state, 'marek');

  garr.x = 8; garr.y = 2; garr.hp = 15;
  bram.x = 9; bram.y = 2; bram.hp = 14;
  talia.x = 6; talia.y = 2; talia.hp = 12;
  durn.x = 7; durn.y = 4; durn.hp = 10;
  vex.x = 6; vex.y = 4; vex.hp = 9;
  kess.x = 8; kess.y = 1;
  marek.x = 8; marek.y = 6;
  vera.x = 1; vera.y = 1;
  soren.x = 5; soren.y = 2;

  activateUnit(state, 'bram', 2);
  executeAction(state, bram, bram.abilities[1], 8, 2, { forcedRoll: 12, stickyEffects: true });

  // Place both combo callouts in open lanes so every unit silhouette & nameplate stays 100% readable.
  state.callouts = [
    {
      x: 8,
      y: 2,
      offsetY: 44,
      text: 'SHOVE → CLIFF DROP +3',
      subtext: 'BODY SLAM +3 · STUNNED IN OIL',
      color: '#ffd166',
      kind: 'combo',
      ttl: 999,
      maxTtl: 999,
      sticky: true,
    },
    {
      x: 6,
      y: 6,
      offsetY: 16,
      text: 'OIL CHAIN ×5 (+4 DMG EACH)',
      subtext: 'IGNITES GARR + DURN + VEX',
      color: '#ff942e',
      kind: 'combo',
      ttl: 999,
      maxTtl: 999,
      sticky: true,
    },
  ];

  activateUnit(state, 'soren', 2);
  state.selectedAbilityIndex = 0;
  state.hoveredTile = { x: 7, y: 2 };
  state.cursorTile = { x: 7, y: 2 };

  recordLog(state, {
    kind: 'combo',
    actorName: 'Bram',
    headline: 'CHAIN SETUP: Bram shoved Garr off Battlement (+3 Cliff +3 Slam) into Oil!',
    why: 'Garr is Stunned inside a 5-tile Pitch Oil trench linked directly to Durn & Vex.',
    advice: 'Trigger Soren’s Cinder Flask on H3 now for OIL CHAIN IGNITE ×5 across 3 foes!',
  });

  state.turnOrder = ['soren', 'vera', 'kess', 'talia', 'garr', 'durn', 'vex', 'marek', 'bram'];
  state.activeUnitId = 'soren';
  refreshAllEnemyIntents(state);
  state.shotLabel = 'combo';
  return state;
}

function stageMiss(seed) {
  const state = createBattleState('sluicegate', seed);
  state.turn = 3;

  const bram = getUnitById(state, 'bram');
  const vera = getUnitById(state, 'vera');
  const soren = getUnitById(state, 'soren');
  const talia = getUnitById(state, 'talia');
  const garr = getUnitById(state, 'garr');
  const kess = getUnitById(state, 'kess');
  const durn = getUnitById(state, 'durn');
  const vex = getUnitById(state, 'vex');
  const marek = getUnitById(state, 'marek');

  bram.x = 4; bram.y = 2; bram.hp = 14;
  talia.x = 5; talia.y = 2;
  soren.x = 3; soren.y = 5;
  garr.x = 6; garr.y = 2; garr.hp = 11;
  kess.x = 8; kess.y = 1; kess.hp = 10;
  durn.x = 7; durn.y = 4;
  vex.x = 5; vex.y = 5;
  marek.x = 7; marek.y = 6;

  activateUnit(state, 'vera', 2);
  vera.x = 4;
  vera.y = 1;
  state.selectedAbilityIndex = 0;
  executeAction(state, vera, vera.abilities[0], 8, 1, { forcedRoll: 74, stickyEffects: true });

  state.hoveredTile = { x: 2, y: 1 };
  state.cursorTile = { x: 8, y: 1 };

  state.turnOrder = ['vera', 'talia', 'kess', 'soren', 'vex', 'bram', 'durn', 'marek', 'garr'];
  state.activeUnitId = 'vera';
  refreshAllEnemyIntents(state);
  state.shotLabel = 'miss';
  return state;
}

function stageVictory(seed) {
  const state = createBattleState('sluicegate', seed);
  state.turn = 7;

  const bram = getUnitById(state, 'bram');
  const vera = getUnitById(state, 'vera');
  const soren = getUnitById(state, 'soren');
  const talia = getUnitById(state, 'talia');
  const garr = getUnitById(state, 'garr');
  const kess = getUnitById(state, 'kess');
  const durn = getUnitById(state, 'durn');
  const vex = getUnitById(state, 'vex');
  const marek = getUnitById(state, 'marek');

  bram.x = 9; bram.y = 6; bram.hp = 11; bram.damageDealt = 22; bram.kills = 1;
  vera.x = 1; vera.y = 1; vera.hp = 9; vera.damageDealt = 24; vera.kills = 2;
  soren.x = 5; soren.y = 5; soren.hp = 7; soren.damageDealt = 19; soren.kills = 1;
  talia.x = 7; talia.y = 6; talia.hp = 10; talia.damageDealt = 14; talia.kills = 0;

  for (const e of [garr, kess, durn, vex]) {
    e.hp = 0;
    e.alive = false;
  }
  state.stats.enemiesDefeated = 4;
  state.stats.totalDamage = 69;
  state.stats.combosTriggered = 4;
  state.stats.shoveCollisions = 2;
  state.stats.flankHits = 3;
  state.stats.shotsFired = 11;
  state.stats.shotsHit = 9;
  state.stats.shotsMissed = 2;
  state.stats.overwatchTriggers = 1;

  for (const [fx, fy] of [[7, 2], [7, 3], [8, 3], [7, 4], [6, 4]]) {
    const t = getTile(state.map, fx, fy);
    if (t) {
      t.terrain = fy <= 3 ? 'fire' : 'stone';
      t.burnTurns = 2;
      t.scorchMarks = 2;
    }
  }

  marek.x = 8;
  marek.y = 6;
  marek.hp = 6;
  activateUnit(state, 'talia', 2);
  executeAction(state, talia, talia.abilities[0], 8, 6, { forcedRoll: 18, stickyEffects: true });

  state.turnOrder = ['talia', 'vera', 'soren', 'bram'];
  checkBattleOutcome(state);
  refreshAllEnemyIntents(state);
  state.shotLabel = 'victory';
  return state;
}

export function applyStagedShot(shotName, seed = 7) {
  if (shotName === 'cover') return stageCover(seed);
  if (shotName === 'combo') return stageCombo(seed);
  if (shotName === 'miss') return stageMiss(seed);
  if (shotName === 'victory') return stageVictory(seed);
  return null;
}

export function getActiveUnitSummary(state) {
  const active = getActiveUnit(state);
  return active ? { id: active.id, name: active.name, ap: active.ap, x: active.x, y: active.y } : null;
}
