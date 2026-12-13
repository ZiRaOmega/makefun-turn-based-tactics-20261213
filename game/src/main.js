// Main game entry point: initializes battle state, schedules enemy turns, drives RAF loop, and exposes shot hooks.

import { executeEnemyTurn, refreshAllEnemyIntents } from './ai.js';
import { createSoundEngine } from './audio.js';
import { advanceTurn, createBattleState, executeAction, getActiveUnit, moveUnit, waitUnitTurn } from './combat.js';
import { attachInputController, clampCursor, resolveSmartTileAction } from './input.js';
import { renderBattle } from './renderer.js';
import { applyStagedShot } from './scenarios.js';
import { computeAbilityTargets, getUnitById, previewAction } from './tactics.js';

function readQueryParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    shot: params.get('shot'),
    seed: Number(params.get('seed')) || 7,
    map: params.get('map') || 'sluicegate',
  };
}

export function bootGame() {
  const canvas = document.getElementById('game');
  if (!canvas) throw new Error('Canvas #game missing');
  const ctx = canvas.getContext('2d');
  const sound = createSoundEngine();
  const query = readQueryParams();

  let state = query.shot ? applyStagedShot(query.shot, query.seed) : createBattleState(query.map, query.seed);
  if (!state) state = createBattleState(query.map, query.seed);
  if (!query.shot) refreshAllEnemyIntents(state);

  let hitboxes = [];
  let aiTimer = null;
  let lastTs = performance.now();

  function clearAiTimer() {
    if (aiTimer !== null) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function scheduleEnemyIfNeeded() {
    clearAiTimer();
    if (query.shot || state.outcome) return;
    const active = getActiveUnit(state);
    if (!active || active.faction !== 'enemy') return;
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (state.outcome) return;
      const enemy = getActiveUnit(state);
      if (!enemy || enemy.faction !== 'enemy') return;
      const res = executeEnemyTurn(state, enemy);
      if (res.attacked) {
        if (res.hit) sound.playHit();
        else sound.playMiss();
      } else if (res.moved) {
        sound.playStep();
      }
      if (!state.outcome) {
        advanceTurn(state);
        refreshAllEnemyIntents(state);
        scheduleEnemyIfNeeded();
      } else if (state.outcome.status === 'victory') {
        sound.playVictory();
      } else {
        sound.playDefeat();
      }
    }, 420);
  }

  function handleSelectAbility(idx) {
    const active = getActiveUnit(state);
    if (!active || active.faction !== 'player' || state.outcome) return;
    if (idx < 0 || idx >= active.abilities.length) return;
    state.selectedAbilityIndex = idx;
    sound.playSelect();
    // Self-target ability executes immediately if clicked again or when selected via hotkey? Keep click-to-confirm on unit, or auto-hover self.
    const ab = active.abilities[idx];
    if (ab.targetType === 'self') {
      state.hoveredTile = { x: active.x, y: active.y };
      state.cursorTile = { x: active.x, y: active.y };
    }
  }

  function handleEndTurn() {
    if (state.outcome) return;
    const active = getActiveUnit(state);
    if (!active || active.faction !== 'player') return;
    sound.playSelect();
    advanceTurn(state);
    refreshAllEnemyIntents(state);
    scheduleEnemyIfNeeded();
  }

  function handleWaitTurn() {
    if (state.outcome) return;
    if (waitUnitTurn(state)) {
      sound.playSelect();
      refreshAllEnemyIntents(state);
      scheduleEnemyIfNeeded();
    }
  }

  function handleRestart() {
    clearAiTimer();
    const nextSeed = query.shot ? query.seed : ((state.seed || 7) + 1);
    state = createBattleState(state.scenarioId, nextSeed);
    refreshAllEnemyIntents(state);
    sound.playSelect();
    scheduleEnemyIfNeeded();
  }

  function handleTileClick(tx, ty) {
    if (state.outcome) return;
    const active = getActiveUnit(state);
    if (!active || active.faction !== 'player') return;

    const decision = resolveSmartTileAction(state, active, tx, ty);
    if (decision.type === 'move') {
      const res = moveUnit(state, active, decision.x, decision.y);
      if (res.ok) {
        sound.playStep();
        refreshAllEnemyIntents(state);
        if (active.ap <= 0 && !state.outcome) {
          advanceTurn(state);
          refreshAllEnemyIntents(state);
          scheduleEnemyIfNeeded();
        }
      }
      return;
    }

    if (decision.type === 'ability') {
      const res = executeAction(state, active, decision.ability, decision.x, decision.y);
      if (res.ok) {
        if (!res.hit) sound.playMiss();
        else if (decision.ability.shoveDist) sound.playShove();
        else if (decision.ability.ignitesOil) sound.playFire();
        else if (decision.ability.shocksWater) sound.playArc();
        else if (decision.ability.targetType === 'ally' || decision.ability.targetType === 'self') sound.playSupport();
        else sound.playHit();

        refreshAllEnemyIntents(state);
        if (state.outcome) {
          if (state.outcome.status === 'victory') sound.playVictory();
          else sound.playDefeat();
        } else if (active.ap <= 0) {
          advanceTurn(state);
          refreshAllEnemyIntents(state);
          scheduleEnemyIfNeeded();
        }
      }
      return;
    }

    // Inspect clicked tile/unit
    state.hoveredTile = { x: tx, y: ty };
    state.cursorTile = { x: tx, y: ty };
    sound.playSelect();
  }

  function handleCycleTarget() {
    const active = getActiveUnit(state);
    if (!active || active.faction !== 'player' || state.outcome) return;
    const ab = active.abilities[state.selectedAbilityIndex] || active.abilities[0];
    const validTargets = [...computeAbilityTargets(state, active, ab).values()].filter((t) => t.valid);
    if (validTargets.length === 0) return;
    const curIdx = validTargets.findIndex((t) => state.cursorTile && t.x === state.cursorTile.x && t.y === state.cursorTile.y);
    const next = validTargets[(curIdx + 1) % validTargets.length];
    state.cursorTile = { x: next.x, y: next.y };
    state.hoveredTile = { x: next.x, y: next.y };
    sound.playSelect();
  }

  const uiCallbacks = {
    onSelectAbility: handleSelectAbility,
    onEndTurn: handleEndTurn,
    onWaitTurn: handleWaitTurn,
    onRestart: handleRestart,
    onToggleMute: () => sound.toggleMute(),
    isMuted: () => sound.isMuted(),
  };

  attachInputController(canvas, {
    getState: () => state,
    getHitboxes: () => hitboxes,
    onFirstGesture: () => sound.unlock(),
    onHover: (tile) => {
      if (query.shot) return;
      state.hoveredTile = tile;
      if (tile) state.cursorTile = tile;
    },
    onTileClick: handleTileClick,
    onSelectAbility: handleSelectAbility,
    onEndTurn: handleEndTurn,
    onWaitTurn: handleWaitTurn,
    onRestart: handleRestart,
    onToggleMute: () => sound.toggleMute(),
    onCycleTarget: handleCycleTarget,
    onMoveCursor: (dx, dy) => {
      const cur = state.cursorTile || { x: 0, y: 0 };
      const next = clampCursor(cur.x + dx, cur.y + dy);
      state.cursorTile = next;
      state.hoveredTile = next;
    },
  });

  // Expose deterministic inspection and scripted playtest API on window.
  window.__gameApi = {
    getState: () => state,
    getActiveUnit: () => getActiveUnit(state),
    getUnit: (id) => getUnitById(state, id),
    preview: (abilityIdx, tx, ty) => {
      const act = getActiveUnit(state);
      return act ? previewAction(state, act, act.abilities[abilityIdx] || act.abilities[0], tx, ty) : null;
    },
    selectAbility: handleSelectAbility,
    clickTile: handleTileClick,
    endTurn: handleEndTurn,
    waitTurn: handleWaitTurn,
    restart: handleRestart,
    stepEnemyNow: () => {
      clearAiTimer();
      const enemy = getActiveUnit(state);
      if (!enemy || enemy.faction !== 'enemy' || state.outcome) return null;
      const res = executeEnemyTurn(state, enemy);
      if (!state.outcome) {
        advanceTurn(state);
        refreshAllEnemyIntents(state);
      }
      return res;
    },
    forceAction: (abilityIdx, tx, ty, forcedRoll = null) => {
      const act = getActiveUnit(state);
      if (!act) return null;
      const res = executeAction(state, act, act.abilities[abilityIdx] || act.abilities[0], tx, ty, { forcedRoll });
      refreshAllEnemyIntents(state);
      return res;
    },
  };

  function tickEffects(dt) {
    if (query.shot) return;
    for (let i = state.callouts.length - 1; i >= 0; i--) {
      if (!state.callouts[i].sticky) {
        state.callouts[i].ttl -= dt;
        if (state.callouts[i].ttl <= 0) state.callouts.splice(i, 1);
      }
    }
    for (let i = state.effects.length - 1; i >= 0; i--) {
      if (!state.effects[i].sticky) {
        state.effects[i].ttl -= dt;
        if (state.effects[i].ttl <= 0) state.effects.splice(i, 1);
      }
    }
  }

  let paintedFrames = 0;
  function frame(ts) {
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    tickEffects(dt);
    const animSec = query.shot ? 1.25 : ts / 1000;
    hitboxes = renderBattle(ctx, state, uiCallbacks, animSec);
    paintedFrames += 1;
    if (paintedFrames >= 2) {
      window.__shotReady = true;
    }
    requestAnimationFrame(frame);
  }

  scheduleEnemyIfNeeded();
  requestAnimationFrame(frame);
}

bootGame();
