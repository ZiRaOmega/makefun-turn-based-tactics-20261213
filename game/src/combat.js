// Battle state lifecycle, initiative turn queue, AP economy, action execution, and win/loss resolution.

import { MAX_TURNS, TERRAIN_RULES, UNIT_CLASSES } from './constants.js';
import { buildScenarioMap, getTile, tileCoordLabel } from './map.js';
import { createRng, rollHit } from './rng.js';
import { computeMoveReach, getUnitById, previewAction } from './tactics.js';

function instantiateUnit(spawn, faction) {
  const blueprint = UNIT_CLASSES[spawn.classKey];
  return {
    id: spawn.id,
    name: spawn.name,
    faction,
    classKey: spawn.classKey,
    role: blueprint.role,
    shortTag: blueprint.shortTag,
    x: spawn.x,
    y: spawn.y,
    facing: faction === 'player' ? 1 : -1,
    hp: blueprint.maxHp,
    maxHp: blueprint.maxHp,
    armor: blueprint.armor,
    move: blueprint.move,
    speed: blueprint.speed,
    ap: 2,
    maxAp: 2,
    alive: true,
    abilities: blueprint.abilities.map((a) => ({ ...a })),
    statuses: {
      burning: 0,
      stunned: false,
      focused: false,
      guarded: false,
      overwatch: false,
    },
    intent: null,
    damageDealt: 0,
    kills: 0,
    actedThisRound: false,
  };
}

export function buildTurnOrder(units) {
  return units
    .filter((u) => u.alive)
    .sort((a, b) => {
      if (b.speed !== a.speed) return b.speed - a.speed;
      if (a.faction !== b.faction) return a.faction === 'player' ? -1 : 1;
      return a.name.localeCompare(b.name);
    })
    .map((u) => u.id);
}

export function createBattleState(scenarioId = 'sluicegate', seed = 7) {
  const map = buildScenarioMap(scenarioId);
  const rng = createRng(seed);
  const units = [
    ...map.playerSpawns.map((s) => instantiateUnit(s, 'player')),
    ...map.enemySpawns.map((s) => instantiateUnit(s, 'enemy')),
  ];
  const turnOrder = buildTurnOrder(units);
  const activeUnitId = turnOrder[0] || null;

  const state = {
    scenarioId: map.id,
    seed,
    map,
    rng,
    turn: 1,
    maxTurns: MAX_TURNS,
    units,
    turnOrder,
    activeUnitId,
    selectedAbilityIndex: 0,
    hoveredTile: null,
    cursorTile: { x: 3, y: 2 },
    overwatchZones: [],
    callouts: [],
    effects: [],
    log: [],
    lastAction: {
      kind: 'info',
      actorName: 'LANTERN GUARD',
      headline: 'Sluicegate Bastion engaged — seize High Ground & ignite Pitch Oil.',
      why: 'Every enemy intent is telegraphed in crimson arrows and listed on the right.',
      advice: 'Cross North Bridge with Talia & Bram, or use Vera on High Ground (+15% Hit).',
      turn: 1,
    },
    stats: {
      totalDamage: 0,
      combosTriggered: 0,
      shoveCollisions: 0,
      flankHits: 0,
      shotsFired: 0,
      shotsHit: 0,
      shotsMissed: 0,
      overwatchTriggers: 0,
      enemiesDefeated: 0,
    },
    outcome: null,
    shotLabel: null,
  };

  startUnitTurn(state, getUnitById(state, activeUnitId), true);
  return state;
}

export function getActiveUnit(state) {
  return getUnitById(state, state.activeUnitId);
}

export function recordLog(state, entry) {
  state.log.unshift({ turn: state.turn, ...entry });
  if (state.log.length > 24) state.log.pop();
  state.lastAction = { turn: state.turn, ...entry };
}

export function addCallout(state, callout) {
  state.callouts.push({
    ttl: callout.sticky ? 999 : 2.6,
    maxTtl: callout.sticky ? 999 : 2.6,
    sticky: Boolean(callout.sticky),
    ...callout,
  });
}

export function checkBattleOutcome(state) {
  if (state.outcome) return state.outcome;
  const enemiesAlive = state.units.filter((u) => u.alive && u.faction === 'enemy').length;
  const playersAlive = state.units.filter((u) => u.alive && u.faction === 'player').length;

  if (enemiesAlive === 0) {
    state.outcome = {
      status: 'victory',
      title: 'BASTION SECURED',
      reason: `All Ashbound Compact raiders eliminated by Turn ${state.turn} of ${state.maxTurns}.`,
      turn: state.turn,
    };
    return state.outcome;
  }
  if (playersAlive === 0) {
    state.outcome = {
      status: 'defeat',
      title: 'LANTERN GUARD FALLEN',
      reason: 'All four Lantern Guard wardens fell in the courtyard.',
      turn: state.turn,
    };
    return state.outcome;
  }
  if (state.turn > state.maxTurns) {
    state.outcome = {
      status: 'defeat',
      title: 'SIEGE CLOCK EXPIRED',
      reason: `Ashbound reinforcements arrived after Turn ${state.maxTurns} with ${enemiesAlive} foes still standing.`,
      turn: state.maxTurns,
    };
    return state.outcome;
  }
  return null;
}

function applyDamage(state, attacker, victim, amount, label = null) {
  if (!victim || !victim.alive || amount <= 0) return { dealt: 0, killed: false };
  const dealt = Math.min(victim.hp, amount);
  victim.hp -= dealt;
  if (attacker) {
    attacker.damageDealt += dealt;
    if (attacker.faction === 'player') state.stats.totalDamage += dealt;
  }
  let killed = false;
  if (victim.hp <= 0) {
    victim.hp = 0;
    victim.alive = false;
    killed = true;
    state.overwatchZones = state.overwatchZones.filter((z) => z.unitId !== victim.id);
    if (attacker) attacker.kills += 1;
    if (victim.faction === 'enemy') state.stats.enemiesDefeated += 1;
  }
  addCallout(state, {
    x: victim.x,
    y: victim.y,
    text: killed ? `-${dealt} KO!` : label ? `-${dealt} ${label}` : `-${dealt}`,
    color: killed ? '#ff645a' : '#ffd166',
    kind: 'damage',
  });
  return { dealt, killed };
}

export function startUnitTurn(state, unit, silent = false) {
  if (!unit || !unit.alive) return;
  unit.ap = unit.maxAp;
  unit.statuses.guarded = false;
  unit.statuses.focused = false;
  unit.statuses.overwatch = false;
  state.overwatchZones = state.overwatchZones.filter((z) => z.unitId !== unit.id);
  state.selectedAbilityIndex = 0;

  const tile = getTile(state.map, unit.x, unit.y);
  if (tile && tile.terrain === 'fire') {
    unit.statuses.burning = Math.max(unit.statuses.burning, 1);
  }
  if (unit.statuses.burning > 0) {
    const res = applyDamage(state, null, unit, 2, 'BURN');
    unit.statuses.burning = Math.max(0, unit.statuses.burning - 1);
    if (!silent) {
      recordLog(state, {
        kind: 'combo',
        actorName: unit.name,
        headline: `${unit.name} suffered ${res.dealt} Burn damage from blazing oil.`,
        why: 'Standing in ignited pitch-oil scorches through armor.',
        advice: 'Step onto flagstone or use Talia’s Rally Horn to cure Burning.',
      });
    }
    if (!unit.alive) {
      checkBattleOutcome(state);
      return;
    }
  }

  if (unit.statuses.stunned) {
    unit.statuses.stunned = false;
    unit.ap = 1;
    if (!silent) {
      recordLog(state, {
        kind: 'info',
        actorName: unit.name,
        headline: `${unit.name} is Staggered from a Wall Slam (1 AP lost).`,
        why: 'Collision impact staggers a unit on its next turn.',
        advice: 'Press the advantage while the enemy only has 1 action.',
      });
    }
  }
}

export function resolveOverwatch(state, mover, tileX, tileY, options = {}) {
  const triggered = [];
  for (let i = state.overwatchZones.length - 1; i >= 0; i--) {
    const zone = state.overwatchZones[i];
    if (zone.faction === mover.faction) continue;
    if (!zone.tiles.some((t) => t.x === tileX && t.y === tileY)) continue;

    const watcher = getUnitById(state, zone.unitId);
    if (!watcher || !watcher.alive) {
      state.overwatchZones.splice(i, 1);
      continue;
    }
    const ability = watcher.abilities.find((a) => a.id === zone.abilityId) || watcher.abilities[0];
    const origAp = watcher.ap;
    watcher.ap = Math.max(1, ability.apCost);
    const preview = previewAction(state, watcher, { ...ability, targetType: 'enemy' }, tileX, tileY);
    watcher.ap = origAp;

    const rollRes = rollHit(state.rng, preview.hitChance, options.forcedRoll ?? null);
    state.overwatchZones.splice(i, 1);
    watcher.statuses.overwatch = false;
    state.stats.overwatchTriggers += 1;

    state.effects.push({
      kind: 'shot',
      fromX: watcher.x,
      fromY: watcher.y,
      toX: tileX,
      toY: tileY,
      hit: rollRes.hit,
      color: '#ffd166',
      ttl: 1.4,
      sticky: Boolean(options.stickyEffects),
    });

    if (rollRes.hit) {
      const dmg = applyDamage(state, watcher, mover, preview.damage, 'OVERWATCH');
      recordLog(state, {
        kind: 'overwatch',
        actorName: watcher.name,
        headline: `OVERWATCH! ${watcher.name} intercepted ${mover.name} for ${dmg.dealt} DMG (${preview.hitChance}%).`,
        why: `${mover.name} stepped into ${watcher.name}'s watched zone at ${tileCoordLabel(tileX, tileY)}.`,
        advice: 'Lock bridge exits with Overwatch to punish enemy advances.',
      });
    } else {
      addCallout(state, {
        x: mover.x,
        y: mover.y,
        text: `OVERWATCH MISS (${preview.hitChance}%)`,
        subtext: preview.missInfo.shortReason,
        color: '#ff645a',
        kind: 'miss',
        sticky: Boolean(options.stickyEffects),
      });
      recordLog(state, {
        kind: 'miss',
        actorName: watcher.name,
        headline: `OVERWATCH MISSED ${mover.name} (${preview.hitChance}% — rolled ${rollRes.roll}).`,
        why: preview.missInfo.why,
        advice: preview.missInfo.advice,
        missBreakdown: { hitChance: preview.hitChance, roll: rollRes.roll, factors: preview.factors },
      });
    }
    triggered.push({ watcherId: watcher.id, hit: rollRes.hit });
    if (!mover.alive) break;
  }
  return triggered;
}

export function moveUnit(state, unit, destX, destY, options = {}) {
  if (!unit || !unit.alive || unit.ap < 1) return { ok: false, reason: 'No AP left' };
  const reach = computeMoveReach(state, unit);
  const path = reach.pathTo(destX, destY);
  if (path.length === 0) return { ok: false, reason: 'Destination unreachable' };

  const startX = unit.x;
  const startY = unit.y;
  unit.ap -= 1;

  for (const step of path) {
    if (step.x !== unit.x) unit.facing = step.x > unit.x ? 1 : -1;
    unit.x = step.x;
    unit.y = step.y;
    const triggers = resolveOverwatch(state, unit, step.x, step.y, options);
    if (!unit.alive) {
      checkBattleOutcome(state);
      return { ok: true, intercepted: true, killed: true, from: { x: startX, y: startY }, to: { x: unit.x, y: unit.y } };
    }
    if (triggers.some((t) => t.hit)) break;
  }

  const destTile = getTile(state.map, unit.x, unit.y);
  const elevNote =
    destTile.elevation === 2
      ? 'High Ground (+15% Hit, +2 Ranged DMG, +1 Range)'
      : destTile.terrain === 'oil'
        ? 'Pitch Oil (flammable — step out before ignition!)'
        : destTile.terrain === 'water'
          ? 'Sluice Canal (conducts Arc Lash lightning!)'
          : TERRAIN_RULES[destTile.terrain].label;

  if (!options.silentLog) {
    recordLog(state, {
      kind: 'info',
      actorName: unit.name,
      headline: `${unit.name} moved to ${tileCoordLabel(unit.x, unit.y)} (${elevNote}).`,
      why: `Moved ${path.length} tile${path.length === 1 ? '' : 's'} — ${unit.ap} AP remaining.`,
      advice: unit.ap > 0 ? 'Preview an attack on an enemy or arm Overwatch.' : 'Press Space to advance to the next unit.',
    });
  }

  checkBattleOutcome(state);
  return { ok: true, from: { x: startX, y: startY }, to: { x: unit.x, y: unit.y }, path };
}

export function executeAction(state, attacker, ability, targetX, targetY, options = {}) {
  const preview = previewAction(state, attacker, ability, targetX, targetY);
  if (!preview.valid) return { ok: false, reason: 'Invalid target or insufficient AP', preview };

  attacker.ap -= ability.apCost;
  if (targetX !== attacker.x) attacker.facing = targetX > attacker.x ? 1 : -1;

  if (ability.targetType === 'self') {
    if (ability.guardArmor) {
      attacker.statuses.guarded = true;
      addCallout(state, { x: attacker.x, y: attacker.y, text: '+2 ARMOR', color: '#8be0ff', kind: 'buff' });
      recordLog(state, {
        kind: 'support',
        actorName: attacker.name,
        headline: `${attacker.name} raised Bulwark (+2 Armor until next turn).`,
        why: 'Braces against ironclad slams and ranged fire.',
        advice: 'Hold the bridge choke while Vera and Soren deal elevated damage.',
      });
    } else if (ability.focusBonus) {
      attacker.statuses.focused = true;
      addCallout(state, { x: attacker.x, y: attacker.y, text: 'FOCUS +20%', color: '#ffd166', kind: 'buff' });
      recordLog(state, {
        kind: 'support',
        actorName: attacker.name,
        headline: `${attacker.name} locked Focus Aim (+20% Hit & +2 DMG next shot).`,
        why: 'Offsets cover or elevation penalties on a follow-up bolt.',
        advice: 'Fire Bolt Volley now to spend Focus Aim.',
      });
    }
    return { ok: true, hit: true, preview };
  }

  if (ability.targetType === 'ally') {
    const ally = preview.target;
    const healed = Math.min(ally.maxHp - ally.hp, ability.healAmount || 0);
    ally.hp += healed;
    ally.ap = Math.min(ally.maxAp + 1, ally.ap + (ability.grantAp || 0));
    ally.statuses.burning = 0;
    ally.statuses.stunned = false;
    addCallout(state, {
      x: ally.x,
      y: ally.y,
      text: `+${healed} HP · +${ability.grantAp} AP`,
      color: '#4cd995',
      kind: 'heal',
      sticky: Boolean(options.stickyEffects),
    });
    recordLog(state, {
      kind: 'support',
      actorName: attacker.name,
      headline: `${attacker.name} rallied ${ally.name} (+${healed} HP, +${ability.grantAp} AP).`,
      why: 'Extinguished hazards and energized an ally for a follow-up strike.',
      advice: `Use ${ally.name}'s bonus AP on their upcoming turn.`,
    });
    return { ok: true, hit: true, preview };
  }

  if (ability.targetType === 'tile_zone') {
    attacker.statuses.overwatch = true;
    state.overwatchZones = state.overwatchZones.filter((z) => z.unitId !== attacker.id);
    state.overwatchZones.push({
      unitId: attacker.id,
      faction: attacker.faction,
      centerX: targetX,
      centerY: targetY,
      tiles: preview.zoneTiles,
      abilityId: attacker.abilities[0].id,
    });
    addCallout(state, {
      x: targetX,
      y: targetY,
      text: 'OVERWATCH SET',
      color: '#ffd166',
      kind: 'buff',
      sticky: Boolean(options.stickyEffects),
    });
    recordLog(state, {
      kind: 'overwatch',
      actorName: attacker.name,
      headline: `${attacker.name} armed Overwatch over ${tileCoordLabel(targetX, targetY)} (${preview.zoneTiles.length} tiles).`,
      why: 'Any foe crossing the amber kill-zone takes an immediate reaction bolt.',
      advice: 'Place Overwatch across bridge exits or enemy advance lanes.',
    });
    return { ok: true, hit: true, preview };
  }

  if (ability.coatsOil) {
    for (const st of preview.splashTiles) {
      const tile = getTile(state.map, st.x, st.y);
      if (tile && tile.terrain === 'stone') tile.terrain = 'oil';
    }
    if (preview.target) applyDamage(state, attacker, preview.target, preview.damage, 'OIL');
    addCallout(state, {
      x: targetX,
      y: targetY,
      text: 'OIL COATED',
      color: '#c9a6ff',
      kind: 'combo',
      sticky: Boolean(options.stickyEffects),
    });
    recordLog(state, {
      kind: 'combo',
      actorName: attacker.name,
      headline: `${attacker.name} drenched ${tileCoordLabel(targetX, targetY)} in Pitch Oil.`,
      why: 'Pitch Oil slows movement and links fire chains across adjacent oil tiles.',
      advice: 'Ignite the oil slick with Cinder Flask or shove a foe into a Brazier.',
    });
    checkBattleOutcome(state);
    return { ok: true, hit: true, preview };
  }

  if (attacker.faction === 'player') state.stats.shotsFired += 1;
  const rollRes = rollHit(state.rng, preview.hitChance, options.forcedRoll ?? null);
  attacker.statuses.focused = false;

  if (!rollRes.hit) {
    if (attacker.faction === 'player') state.stats.shotsMissed += 1;
    const deflectTile = preview.los?.blockerTile || { x: targetX, y: targetY };
    state.effects.push({
      kind: 'miss_shot',
      fromX: attacker.x,
      fromY: attacker.y,
      toX: targetX,
      toY: targetY,
      blockerX: deflectTile.x,
      blockerY: deflectTile.y,
      color: '#ff645a',
      ttl: 2.2,
      sticky: Boolean(options.stickyEffects),
    });
    addCallout(state, {
      x: targetX,
      y: targetY,
      text: `MISSED (${preview.hitChance}%)`,
      subtext: preview.missInfo.shortReason,
      color: '#ff645a',
      kind: 'miss',
      sticky: Boolean(options.stickyEffects),
    });
    recordLog(state, {
      kind: 'miss',
      actorName: attacker.name,
      headline: `${attacker.name}'s ${ability.name} MISSED ${preview.target?.name || tileCoordLabel(targetX, targetY)} (${preview.hitChance}% — rolled ${rollRes.roll}).`,
      why: preview.missInfo.why,
      advice: preview.missInfo.advice,
      missBreakdown: {
        attackerName: attacker.name,
        targetName: preview.target?.name || tileCoordLabel(targetX, targetY),
        abilityName: ability.name,
        hitChance: preview.hitChance,
        roll: rollRes.roll,
        factors: preview.factors,
      },
    });
    return { ok: true, hit: false, roll: rollRes.roll, preview };
  }

  if (attacker.faction === 'player') state.stats.shotsHit += 1;
  if (preview.flanking && attacker.faction === 'player') state.stats.flankHits += 1;

  state.effects.push({
    kind: ability.shocksWater ? 'arc' : ability.ignitesOil ? 'fire_arc' : 'shot',
    fromX: attacker.x,
    fromY: attacker.y,
    toX: targetX,
    toY: targetY,
    chainTiles: preview.chainTiles,
    hit: true,
    color: ability.shocksWater ? '#6ce5ff' : ability.ignitesOil ? '#ff942e' : '#ffd166',
    ttl: 1.8,
    sticky: Boolean(options.stickyEffects),
  });

  let totalDealt = 0;
  const comboNotes = [];

  if (preview.target) {
    const mainRes = applyDamage(state, attacker, preview.target, preview.damage);
    totalDealt += mainRes.dealt;
    if (preview.flanking) comboNotes.push('Flanking Pincer');
  }

  if (preview.shove && preview.target && preview.target.alive) {
    const shove = preview.shove;
    const oldX = preview.target.x;
    const oldY = preview.target.y;
    preview.target.x = shove.endX;
    preview.target.y = shove.endY;

    if (shove.movedTiles > 0) {
      state.effects.push({
        kind: 'shove_arrow',
        fromX: oldX,
        fromY: oldY,
        toX: shove.endX,
        toY: shove.endY,
        color: '#ffd166',
        ttl: 2.0,
        sticky: Boolean(options.stickyEffects),
      });
    }

    if (shove.bonusDamage > 0) {
      const bonusRes = applyDamage(state, attacker, preview.target, shove.bonusDamage, shove.cliffDrop ? 'CLIFF' : 'SLAM');
      totalDealt += bonusRes.dealt;
      if (attacker.faction === 'player') {
        state.stats.shoveCollisions += 1;
        state.stats.combosTriggered += 1;
      }
      if (shove.cliffDrop) comboNotes.push('Cliff Drop (+3)');
      if (shove.wallSlam) comboNotes.push(`Wall Slam into ${shove.wallBlocker} (+3 & Stun)`);
      if (shove.brazierDunk) {
        preview.target.statuses.burning = 2;
        comboNotes.push('Brazier Dunk (+3 & Burning)');
      }
    }
    if (shove.stuns && preview.target.alive) preview.target.statuses.stunned = true;
    if (shove.wallUnitId) {
      const bumped = getUnitById(state, shove.wallUnitId);
      if (bumped && bumped.alive) {
        const bumpRes = applyDamage(state, attacker, bumped, 2, 'COLLIDE');
        totalDealt += bumpRes.dealt;
      }
    }
    if (shove.summaryTags.length > 0) {
      addCallout(state, {
        x: shove.endX,
        y: shove.endY,
        text: shove.summaryTags[0],
        subtext: shove.summaryTags.slice(1).join(' · '),
        color: '#ffb347',
        kind: 'combo',
        sticky: Boolean(options.stickyEffects),
      });
    }
  }

  if (ability.ignitesOil) {
    for (const ct of preview.chainTiles) {
      const tile = getTile(state.map, ct.x, ct.y);
      if (tile) {
        tile.terrain = 'fire';
        tile.burnTurns = 3;
        tile.scorchMarks += 1;
      }
    }
    if (preview.chainTiles.length > 0) {
      if (attacker.faction === 'player') state.stats.combosTriggered += 1;
      comboNotes.push(`Oil Chain Ignite ×${preview.chainTiles.length}`);
      if (preview.target && preview.target.alive && preview.chainTiles.some((c) => c.x === preview.target.x && c.y === preview.target.y)) {
        const burnRes = applyDamage(state, attacker, preview.target, 4, 'OIL IGNITE');
        preview.target.statuses.burning = 2;
        totalDealt += burnRes.dealt;
      }
      addCallout(state, {
        x: targetX,
        y: targetY,
        text: `OIL CHAIN ×${preview.chainTiles.length}`,
        subtext: 'CONNECTED OIL IGNITED!',
        color: '#ff942e',
        kind: 'combo',
        sticky: Boolean(options.stickyEffects),
      });
    }
    for (const sec of preview.secondaryHits) {
      if (sec.unit.alive) {
        const sRes = applyDamage(state, attacker, sec.unit, sec.damage, 'CHAIN');
        sec.unit.statuses.burning = 2;
        totalDealt += sRes.dealt;
      }
    }
  }

  if (ability.shocksWater && preview.chainTiles.length > 0) {
    if (attacker.faction === 'player') state.stats.combosTriggered += 1;
    comboNotes.push('Sluice Water Arc');
    if (preview.target && preview.target.alive) {
      const arcRes = applyDamage(state, attacker, preview.target, 3, 'SHOCK');
      totalDealt += arcRes.dealt;
    }
    for (const sec of preview.secondaryHits) {
      if (sec.unit.alive) {
        const sRes = applyDamage(state, attacker, sec.unit, sec.damage, 'WATER ARC');
        totalDealt += sRes.dealt;
      }
    }
  }

  const outcome = checkBattleOutcome(state);
  const targetName = preview.target ? preview.target.name : tileCoordLabel(targetX, targetY);
  const isCombo = comboNotes.length > 0;
  recordLog(state, {
    kind: isCombo ? 'combo' : 'hit',
    actorName: attacker.name,
    headline: `${attacker.name} hit ${targetName} with ${ability.name} for ${totalDealt} DMG (${preview.hitChance}%).`,
    why: isCombo
      ? `Combo triggered: ${comboNotes.join(' + ')}.`
      : preview.factors
          .filter((f) => f.code !== 'base')
          .map((f) => `${f.label} (${f.value >= 0 ? '+' : ''}${f.value}%)`)
          .join(', ') || 'Clean unobstructed line of sight.',
    advice: outcome
      ? outcome.status === 'victory'
        ? 'All Ashbound raiders routed — Sluicegate Bastion secured!'
        : 'Battle ended — press R to launch a fresh skirmish.'
      : preview.target && !preview.target.alive
        ? `${preview.target.name} defeated! Shift pressure onto the next telegraphed threat.`
        : attacker.ap > 0
          ? `${attacker.name} still has ${attacker.ap} AP — follow up or reposition behind cover.`
          : 'Press Space to advance initiative to the next unit.',
  });

  return { ok: true, hit: true, totalDealt, comboNotes, preview };
}

export function waitUnitTurn(state) {
  const active = getActiveUnit(state);
  if (!active || active.faction !== 'player' || state.outcome) return false;
  const idx = state.turnOrder.indexOf(active.id);
  if (idx === -1 || idx >= state.turnOrder.length - 1) return false;
  state.turnOrder.splice(idx, 1);
  state.turnOrder.push(active.id);
  state.activeUnitId = state.turnOrder[idx];
  startUnitTurn(state, getActiveUnit(state));
  recordLog(state, {
    kind: 'info',
    actorName: active.name,
    headline: `${active.name} delayed turn to end of round.`,
    why: 'Waiting lets enemies walk into Overwatch or exposes flanks.',
    advice: 'Watch the top Initiative Queue to see when your delayed unit acts.',
  });
  return true;
}

export function advanceTurn(state) {
  if (state.outcome) return null;
  const current = getActiveUnit(state);
  if (current) current.actedThisRound = true;

  state.turnOrder = state.turnOrder.filter((id) => {
    const u = getUnitById(state, id);
    return u && u.alive;
  });

  const nextId = state.turnOrder.find((id) => {
    const u = getUnitById(state, id);
    return u && u.alive && !u.actedThisRound;
  });

  if (nextId) {
    state.activeUnitId = nextId;
    startUnitTurn(state, getUnitById(state, nextId));
    checkBattleOutcome(state);
    return getActiveUnit(state);
  }

  state.turn += 1;
  for (let y = 0; y < state.map.rows; y++) {
    for (let x = 0; x < state.map.cols; x++) {
      const t = state.map.tiles[y][x];
      if (t.terrain === 'fire') {
        t.burnTurns -= 1;
        if (t.burnTurns <= 0) {
          t.terrain = 'stone';
          t.scorchMarks += 1;
        }
      }
    }
  }

  for (const u of state.units) u.actedThisRound = false;
  if (checkBattleOutcome(state)) return null;

  state.turnOrder = buildTurnOrder(state.units);
  state.activeUnitId = state.turnOrder[0] || null;
  startUnitTurn(state, getActiveUnit(state));
  checkBattleOutcome(state);
  return getActiveUnit(state);
}
