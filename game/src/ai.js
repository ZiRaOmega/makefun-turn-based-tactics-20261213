// Tactical enemy AI planner and telegrapher: computes readable intents shown on board and roster.

import { executeAction, moveUnit } from './combat.js';
import { getTile, manhattan, tileCoordLabel } from './map.js';
import { computeMoveReach, previewAction } from './tactics.js';

function scorePlan(state, enemy, movePos, target, preview) {
  const tile = getTile(state.map, movePos.x, movePos.y);
  let score = 0;
  if (preview && preview.valid) {
    score += preview.totalDamage * 9 * (preview.hitChance / 100);
    if (preview.lethal) score += 45;
    if (preview.flanking) score += 16;
    if (preview.chainTiles.length > 0) score += 22;
    if (preview.shove && preview.shove.bonusDamage > 0) score += 18;
  }
  if (tile) {
    if (tile.elevation >= 2 && enemy.abilities[0]?.ranged) score += 14;
    if (tile.terrain === 'fire') score -= 30;
    if (tile.terrain === 'oil') score -= 6;
    if (tile.terrain === 'beacon') score += 8;
  }
  if (target) {
    const dist = manhattan(movePos, target);
    const ideal = enemy.abilities[0]?.ranged ? 4 : 1;
    score -= Math.abs(dist - ideal) * 2.5;
  }
  return score;
}

export function planEnemyIntent(state, enemy) {
  if (!enemy || !enemy.alive) return null;
  const players = state.units.filter((u) => u.alive && u.faction === 'player');
  if (players.length === 0) return null;

  const ability = enemy.abilities[0];
  const reach = computeMoveReach(state, enemy);
  const candidates = [{ x: enemy.x, y: enemy.y }, ...reach.tiles.values()];

  const origX = enemy.x;
  const origY = enemy.y;
  const origAp = enemy.ap;
  enemy.ap = Math.max(2, enemy.maxAp);

  let best = null;
  for (const pos of candidates) {
    enemy.x = pos.x;
    enemy.y = pos.y;
    for (const target of players) {
      const preview = previewAction(state, enemy, ability, target.x, target.y);
      if (preview.valid) {
        const score = scorePlan(state, enemy, pos, target, preview);
        if (!best || score > best.score) {
          best = {
            type: 'attack',
            score,
            moveX: pos.x,
            moveY: pos.y,
            needsMove: pos.x !== origX || pos.y !== origY,
            targetId: target.id,
            targetName: target.name,
            targetX: target.x,
            targetY: target.y,
            abilityId: ability.id,
            abilityName: ability.name,
            damage: preview.totalDamage,
            hitChance: preview.hitChance,
            label: `${ability.name.split(' ')[0]} → ${target.name} (${preview.totalDamage} DMG · ${preview.hitChance}%)`,
          };
        }
      }
    }
  }

  // Fallback: advance toward closest player unit if no attack is in reach this turn.
  if (!best) {
    const nearest = [...players].sort((a, b) => manhattan(enemy, a) - manhattan(enemy, b))[0];
    let bestAdvance = { x: origX, y: origY, score: -9999 };
    for (const pos of candidates) {
      const tile = getTile(state.map, pos.x, pos.y);
      let s = -manhattan(pos, nearest) * 10;
      if (tile?.terrain === 'fire') s -= 40;
      if (tile?.elevation >= 2 && ability.ranged) s += 10;
      if (s > bestAdvance.score) bestAdvance = { x: pos.x, y: pos.y, score: s };
    }
    best = {
      type: 'advance',
      score: bestAdvance.score,
      moveX: bestAdvance.x,
      moveY: bestAdvance.y,
      needsMove: bestAdvance.x !== origX || bestAdvance.y !== origY,
      targetId: nearest.id,
      targetName: nearest.name,
      targetX: nearest.x,
      targetY: nearest.y,
      abilityId: ability.id,
      abilityName: ability.name,
      damage: 0,
      hitChance: 0,
      label: `Advance → ${tileCoordLabel(bestAdvance.x, bestAdvance.y)} (eyes ${nearest.name})`,
    };
  }

  enemy.x = origX;
  enemy.y = origY;
  enemy.ap = origAp;
  enemy.intent = best;
  return best;
}

export function refreshAllEnemyIntents(state) {
  for (const unit of state.units) {
    if (unit.faction === 'enemy') {
      unit.intent = unit.alive ? planEnemyIntent(state, unit) : null;
    }
  }
}

export function executeEnemyTurn(state, enemy, options = {}) {
  if (!enemy || !enemy.alive || state.outcome) return { acted: false };
  const intent = planEnemyIntent(state, enemy);
  if (!intent) return { acted: false };

  let moved = false;
  if (intent.needsMove && enemy.ap >= 1) {
    const moveRes = moveUnit(state, enemy, intent.moveX, intent.moveY, {
      silentLog: intent.type === 'attack',
      ...options,
    });
    moved = moveRes.ok;
    if (!enemy.alive || state.outcome) {
      refreshAllEnemyIntents(state);
      return { acted: true, moved, intercepted: true };
    }
  }

  if (intent.type === 'attack' && enemy.ap >= 1) {
    const target = state.units.find((u) => u.id === intent.targetId && u.alive);
    const ability = enemy.abilities[0];
    if (target) {
      const actionRes = executeAction(state, enemy, ability, target.x, target.y, options);
      refreshAllEnemyIntents(state);
      return { acted: true, moved, attacked: actionRes.ok, hit: actionRes.hit };
    }
  }

  refreshAllEnemyIntents(state);
  return { acted: moved, moved, attacked: false };
}
