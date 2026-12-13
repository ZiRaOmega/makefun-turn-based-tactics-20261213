// Tactical calculations: Dijkstra movement, Bresenham line-of-sight cover, flanking, shove physics, and action previews.

import { TACTICAL_MODIFIERS, TERRAIN_RULES } from './constants.js';
import { findConnectedSurface, getTile, inBounds, isPassableTile, manhattan, tileCoordLabel, tileKey } from './map.js';

export function getUnitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

export function getUnitById(state, id) {
  return state.units.find((u) => u.id === id) || null;
}

export function getEffectiveRange(map, unit, ability) {
  const tile = getTile(map, unit.x, unit.y);
  let maxRange = ability.maxRange;
  if (ability.ranged && tile && tile.elevation >= 2) {
    maxRange += TACTICAL_MODIFIERS.highGroundRange;
  }
  return { minRange: ability.minRange, maxRange };
}

export function computeMoveReach(state, unit) {
  const best = new Map();
  const startKey = tileKey(unit.x, unit.y);
  const startTile = getTile(state.map, unit.x, unit.y);
  if (!startTile) {
    return { tiles: best, pathTo: () => [] };
  }

  best.set(startKey, { x: unit.x, y: unit.y, cost: 0, parent: null });
  const queue = [{ x: unit.x, y: unit.y, cost: 0 }];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    const curTile = getTile(state.map, cur.x, cur.y);

    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isPassableTile(state.map, nx, ny)) continue;
      const nextTile = getTile(state.map, nx, ny);
      if (Math.abs(nextTile.elevation - curTile.elevation) > 1) continue;

      const occupant = getUnitAt(state, nx, ny);
      if (occupant && occupant.faction !== unit.faction) continue;

      const stepCost = TERRAIN_RULES[nextTile.terrain]?.moveCost ?? 1;
      const nextCost = cur.cost + stepCost;
      if (nextCost > unit.move) continue;

      const key = tileKey(nx, ny);
      const prev = best.get(key);
      if (!prev || nextCost < prev.cost) {
        best.set(key, { x: nx, y: ny, cost: nextCost, parent: tileKey(cur.x, cur.y) });
        queue.push({ x: nx, y: ny, cost: nextCost });
      }
    }
  }

  // Filter out start tile and tiles occupied by friendly units as final destinations.
  const destinations = new Map();
  for (const [key, node] of best.entries()) {
    if (key === startKey) continue;
    if (getUnitAt(state, node.x, node.y)) continue;
    destinations.set(key, node);
  }

  function pathTo(tx, ty) {
    const endKey = tileKey(tx, ty);
    if (!best.has(endKey)) return [];
    const path = [];
    let cursor = best.get(endKey);
    while (cursor && cursor.parent !== null) {
      path.push({ x: cursor.x, y: cursor.y });
      cursor = best.get(cursor.parent);
    }
    path.reverse();
    return path;
  }

  return { tiles: destinations, allVisited: best, pathTo };
}

export function traceLineOfSight(map, ax, ay, tx, ty) {
  const rayTiles = [];
  let x0 = ax;
  let y0 = ay;
  const dx = Math.abs(tx - x0);
  const dy = Math.abs(ty - y0);
  const sx = x0 < tx ? 1 : -1;
  const sy = y0 < ty ? 1 : -1;
  let err = dx - dy;

  while (true) {
    rayTiles.push({ x: x0, y: y0 });
    if (x0 === tx && y0 === ty) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }

  const attackerTile = getTile(map, ax, ay);
  const targetTile = getTile(map, tx, ty);
  let coverPenalty = 0;
  let coverLabel = 'Exposed';
  let blockerTile = null;

  // Check obstacles strictly between attacker and target along the sightline.
  for (let i = 1; i < rayTiles.length - 1; i++) {
    const p = rayTiles[i];
    const t = getTile(map, p.x, p.y);
    if (!t) continue;
    const rule = TERRAIN_RULES[t.terrain];
    if (rule && rule.cover > 0) {
      // High ground overlooking low parapet reduces cover slightly, except full bastion pillars.
      const effectiveCover =
        t.terrain === 'pillar'
          ? TACTICAL_MODIFIERS.fullCoverPenalty
          : attackerTile && targetTile && attackerTile.elevation > targetTile.elevation && t.elevation <= targetTile.elevation
            ? -10
            : -rule.cover;
      if (effectiveCover < coverPenalty) {
        coverPenalty = effectiveCover;
        coverLabel = t.terrain === 'pillar' ? 'Full Cover (Bastion Wall)' : `Half Cover (${rule.label})`;
        blockerTile = { x: t.x, y: t.y, terrain: t.terrain, label: rule.label };
      }
    }
  }

  // Also check directional cover immediately adjacent to the target on the side facing the attacker.
  const dirX = Math.sign(ax - tx);
  const dirY = Math.sign(ay - ty);
  const adjChecks = [];
  if (dirX !== 0) adjChecks.push({ x: tx + dirX, y: ty });
  if (dirY !== 0) adjChecks.push({ x: tx, y: ty + dirY });
  for (const adj of adjChecks) {
    if (adj.x === ax && adj.y === ay) continue;
    const t = getTile(map, adj.x, adj.y);
    if (!t) continue;
    const rule = TERRAIN_RULES[t.terrain];
    if (rule && rule.cover > 0) {
      const effectiveCover = t.terrain === 'pillar' ? TACTICAL_MODIFIERS.fullCoverPenalty : -rule.cover;
      if (effectiveCover < coverPenalty) {
        coverPenalty = effectiveCover;
        coverLabel = t.terrain === 'pillar' ? 'Full Cover (Bastion Wall)' : `Half Cover (${rule.label})`;
        blockerTile = { x: t.x, y: t.y, terrain: t.terrain, label: rule.label };
      }
    }
  }

  return { coverPenalty, coverLabel, blockerTile, rayTiles };
}

export function isFlanking(state, attacker, target) {
  if (!attacker || !target || attacker.faction === target.faction) return false;
  const dist = manhattan(attacker, target);
  if (dist > 2) return false;
  const allies = state.units.filter(
    (u) => u.alive && u.faction === attacker.faction && u.id !== attacker.id && manhattan(u, target) <= 1,
  );
  if (allies.length === 0) return false;
  const ax = attacker.x - target.x;
  const ay = attacker.y - target.y;
  for (const ally of allies) {
    const bx = ally.x - target.x;
    const by = ally.y - target.y;
    // Opposite or perpendicular pincer counts as flanking.
    if (ax * bx + ay * by <= 0) return true;
  }
  return false;
}

export function simulateShove(state, pusher, target, dist) {
  const rawDx = target.x - pusher.x;
  const rawDy = target.y - pusher.y;
  let dx = 0;
  let dy = 0;
  if (Math.abs(rawDx) >= Math.abs(rawDy)) {
    dx = Math.sign(rawDx) || 1;
  } else {
    dy = Math.sign(rawDy) || 1;
  }

  let curX = target.x;
  let curY = target.y;
  const path = [{ x: curX, y: curY }];
  let movedTiles = 0;
  let wallSlam = false;
  let wallBlocker = null;
  let wallUnitId = null;
  let cliffDrop = false;
  let brazierDunk = false;
  let bonusDamage = 0;
  let stuns = false;
  const summaryTags = [];

  for (let step = 0; step < dist; step++) {
    const nx = curX + dx;
    const ny = curY + dy;
    const prevTile = getTile(state.map, curX, curY);
    if (!inBounds(nx, ny)) {
      wallSlam = true;
      wallBlocker = 'Bastion Edge';
      bonusDamage += TACTICAL_MODIFIERS.wallSlamDamage;
      stuns = true;
      summaryTags.push(`WALL SLAM +${TACTICAL_MODIFIERS.wallSlamDamage} & STUN`);
      break;
    }

    const nextTile = getTile(state.map, nx, ny);
    const otherUnit = getUnitAt(state, nx, ny);

    if (nextTile.terrain === 'brazier') {
      brazierDunk = true;
      bonusDamage += TACTICAL_MODIFIERS.brazierDunkDamage;
      summaryTags.push(`BRAZIER BURN +${TACTICAL_MODIFIERS.brazierDunkDamage}`);
      break;
    }

    if (!isPassableTile(state.map, nx, ny) || (prevTile && nextTile.elevation > prevTile.elevation)) {
      wallSlam = true;
      wallBlocker = TERRAIN_RULES[nextTile.terrain]?.label || 'Cliff Face';
      bonusDamage += TACTICAL_MODIFIERS.wallSlamDamage;
      stuns = true;
      summaryTags.push(`WALL SLAM +${TACTICAL_MODIFIERS.wallSlamDamage} & STUN`);
      break;
    }

    if (otherUnit && otherUnit.id !== target.id) {
      wallSlam = true;
      wallBlocker = otherUnit.name;
      wallUnitId = otherUnit.id;
      bonusDamage += TACTICAL_MODIFIERS.wallSlamDamage;
      stuns = true;
      summaryTags.push(`BODY SLAM ${otherUnit.name} +${TACTICAL_MODIFIERS.wallSlamDamage}`);
      break;
    }

    if (prevTile && nextTile.elevation < prevTile.elevation) {
      cliffDrop = true;
      bonusDamage += TACTICAL_MODIFIERS.cliffDropDamage;
      summaryTags.push(`CLIFF DROP +${TACTICAL_MODIFIERS.cliffDropDamage}`);
    }

    curX = nx;
    curY = ny;
    movedTiles++;
    path.push({ x: curX, y: curY });
  }

  const endTile = getTile(state.map, curX, curY);
  const landedOnOil = endTile?.terrain === 'oil';
  const landedOnFire = endTile?.terrain === 'fire';
  if (landedOnFire) {
    bonusDamage += TERRAIN_RULES.fire.burnDamage;
    summaryTags.push(`FIRE DUNK +${TERRAIN_RULES.fire.burnDamage}`);
  } else if (landedOnOil) {
    summaryTags.push('INTO OIL POOL');
  }

  return {
    dx,
    dy,
    endX: curX,
    endY: curY,
    path,
    movedTiles,
    wallSlam,
    wallBlocker,
    wallUnitId,
    cliffDrop,
    brazierDunk,
    landedOnOil,
    landedOnFire,
    bonusDamage,
    stuns,
    summaryTags,
  };
}

export function computeAbilityTargets(state, unit, ability) {
  const targets = new Map();
  if (!unit || !ability || unit.ap < ability.apCost) return targets;

  if (ability.targetType === 'self') {
    targets.set(tileKey(unit.x, unit.y), { x: unit.x, y: unit.y, valid: true, hasTarget: true });
    return targets;
  }

  const { minRange, maxRange } = getEffectiveRange(state.map, unit, ability);
  for (let y = 0; y < state.map.rows; y++) {
    for (let x = 0; x < state.map.cols; x++) {
      const d = manhattan(unit, { x, y });
      if (d < minRange || d > maxRange) continue;
      const occupant = getUnitAt(state, x, y);
      let valid = false;
      if (ability.targetType === 'enemy') {
        valid = Boolean(occupant && occupant.faction !== unit.faction);
      } else if (ability.targetType === 'ally') {
        valid = Boolean(occupant && occupant.faction === unit.faction && occupant.id !== unit.id);
      } else if (ability.targetType === 'any_tile') {
        valid = isPassableTile(state.map, x, y);
      } else if (ability.targetType === 'tile_zone') {
        valid = isPassableTile(state.map, x, y);
      }
      targets.set(tileKey(x, y), {
        x,
        y,
        inRange: true,
        valid,
        hasTarget: Boolean(occupant),
      });
    }
  }
  return targets;
}

export function explainMissReason(preview) {
  const penalties = preview.factors.filter((f) => f.value < 0);
  if (penalties.length === 0) {
    return {
      shortReason: `GLANCING MISS (${preview.hitChance}%)`,
      why: `${preview.attacker.name}'s ${preview.ability.name} missed on a ${preview.hitChance}% shot — target evaded clean sightline.`,
      advice: 'Move to Elevated Battlement (+15% Hit) or apply Focus Aim (+20%) before firing.',
    };
  }
  const parts = penalties.map((p) => `${p.label} (${p.value}%)`);
  const shortParts = penalties.map((p) => `${p.shortLabel || p.label} ${p.value}%`).join(' · ');
  const adviceParts = [];
  if (penalties.some((p) => p.code === 'low_ground')) {
    adviceParts.push('climb to High Ground (+15% Hit)');
  }
  if (penalties.some((p) => p.code === 'cover')) {
    adviceParts.push(`Shove ${preview.target?.name || 'foe'} off cover or flank to bypass it`);
  }
  return {
    shortReason: shortParts.toUpperCase(),
    why: `Hit dropped to ${preview.hitChance}% because of ${parts.join(' and ')}.`,
    advice:
      adviceParts.length > 0
        ? `Fix: ${adviceParts.join(' or ')}.`
        : 'Fix: Flank from the opposite side (+20% Hit) or use Focus Aim.',
  };
}

export function previewAction(state, attacker, ability, targetX, targetY) {
  const targetTile = getTile(state.map, targetX, targetY);
  const attackerTile = getTile(state.map, attacker.x, attacker.y);
  const target = getUnitAt(state, targetX, targetY);

  const base = {
    valid: false,
    attacker,
    ability,
    targetX,
    targetY,
    target,
    hitChance: ability.baseHit ?? 100,
    baseDamage: ability.baseDamage ?? 0,
    damage: 0,
    bonusDamage: 0,
    totalDamage: 0,
    armorMitigated: 0,
    lethal: false,
    factors: [],
    damageFactors: [],
    los: null,
    flanking: false,
    shove: null,
    splashTiles: [],
    chainTiles: [],
    secondaryHits: [],
    zoneTiles: [],
    comboLabels: [],
    missInfo: null,
  };

  if (!targetTile || !attackerTile) return base;
  if (attacker.ap < ability.apCost) return base;

  const { minRange, maxRange } = getEffectiveRange(state.map, attacker, ability);
  const dist = manhattan(attacker, { x: targetX, y: targetY });
  if (ability.targetType !== 'self' && (dist < minRange || dist > maxRange)) return base;

  if (ability.targetType === 'self') {
    base.valid = true;
    base.hitChance = 100;
    base.comboLabels.push(ability.guardArmor ? `+${ability.guardArmor} ARMOR · GUARD` : `+${ability.focusBonus}% HIT · +2 DMG`);
    return base;
  }

  if (ability.targetType === 'ally') {
    if (!target || target.faction !== attacker.faction || target.id === attacker.id) return base;
    base.valid = true;
    base.hitChance = 100;
    base.comboLabels.push(`HEAL +${ability.healAmount} HP · +${ability.grantAp} AP`);
    return base;
  }

  if (ability.targetType === 'tile_zone') {
    if (!isPassableTile(state.map, targetX, targetY)) return base;
    base.valid = true;
    base.hitChance = ability.baseHit;
    const r = ability.zoneRadius ?? 1;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const zx = targetX + dx;
        const zy = targetY + dy;
        if (isPassableTile(state.map, zx, zy)) base.zoneTiles.push({ x: zx, y: zy });
      }
    }
    base.comboLabels.push(`OVERWATCH ZONE (${base.zoneTiles.length} TILES)`);
    return base;
  }

  if (ability.targetType === 'enemy' && (!target || target.faction === attacker.faction)) {
    return base;
  }
  if (ability.targetType === 'any_tile' && !isPassableTile(state.map, targetX, targetY)) {
    return base;
  }

  base.valid = true;

  // Hit chance calculation
  let hit = ability.baseHit ?? 85;
  base.factors.push({ code: 'base', label: 'Base Accuracy', shortLabel: 'Base', value: hit, kind: 'neutral' });

  const elevDiff = attackerTile.elevation - targetTile.elevation;
  if (elevDiff > 0) {
    hit += TACTICAL_MODIFIERS.highGroundHit;
    base.factors.push({
      code: 'high_ground',
      label: 'High Ground',
      shortLabel: 'High Ground',
      value: TACTICAL_MODIFIERS.highGroundHit,
      kind: 'good',
    });
  } else if (elevDiff < 0) {
    hit += TACTICAL_MODIFIERS.lowGroundHit;
    base.factors.push({
      code: 'low_ground',
      label: 'Uphill Shot',
      shortLabel: 'Uphill',
      value: TACTICAL_MODIFIERS.lowGroundHit,
      kind: 'bad',
    });
  }

  if (attackerTile.terrain === 'beacon') {
    hit += TERRAIN_RULES.beacon.accuracyBonus;
    base.factors.push({
      code: 'beacon',
      label: 'Vantage Sigil',
      shortLabel: 'Sigil',
      value: TERRAIN_RULES.beacon.accuracyBonus,
      kind: 'good',
    });
  }

  if (attacker.statuses.focused) {
    hit += 20;
    base.factors.push({ code: 'focus', label: 'Focus Aim', shortLabel: 'Focus', value: 20, kind: 'good' });
  }

  const flanking = target ? isFlanking(state, attacker, target) : false;
  base.flanking = flanking;
  if (flanking) {
    hit += TACTICAL_MODIFIERS.flankHitBonus;
    base.factors.push({
      code: 'flank',
      label: 'Flanking Pincer',
      shortLabel: 'Flank',
      value: TACTICAL_MODIFIERS.flankHitBonus,
      kind: 'good',
    });
  }

  // Line-of-sight & cover for ranged or reach attacks
  if (ability.ranged || dist > 1) {
    const los = traceLineOfSight(state.map, attacker.x, attacker.y, targetX, targetY);
    base.los = los;
    if (los.coverPenalty < 0 && !flanking) {
      hit += los.coverPenalty;
      base.factors.push({
        code: 'cover',
        label: los.coverLabel,
        shortLabel: los.coverPenalty <= -35 ? 'Full Cover' : 'Half Cover',
        value: los.coverPenalty,
        kind: 'bad',
      });
    } else if (los.coverPenalty < 0 && flanking) {
      base.factors.push({
        code: 'cover_bypass',
        label: 'Cover Bypassed (Flank)',
        shortLabel: 'Bypass',
        value: 0,
        kind: 'good',
      });
    }
  }

  // Area tile attacks (Cinder Flask, Oil Pitch) always land on the tile if unobstructed.
  if (ability.targetType === 'any_tile') {
    hit = Math.max(95, hit);
  }

  base.hitChance = Math.max(TACTICAL_MODIFIERS.minHitChance, Math.min(TACTICAL_MODIFIERS.maxHitChance, hit));

  // Damage math
  let rawDamage = ability.baseDamage ?? 0;
  base.damageFactors.push({ label: ability.name, value: rawDamage });

  if (elevDiff > 0 && ability.ranged) {
    rawDamage += TACTICAL_MODIFIERS.highGroundDamage;
    base.damageFactors.push({ label: 'High Ground', value: TACTICAL_MODIFIERS.highGroundDamage });
  }
  if (attacker.statuses.focused) {
    rawDamage += 2;
    base.damageFactors.push({ label: 'Focus Aim', value: 2 });
  }
  if (flanking) {
    const flankDmg = TACTICAL_MODIFIERS.flankDamageBonus + (ability.extraFlankDamage || 0);
    rawDamage += flankDmg;
    base.damageFactors.push({ label: 'Flank Bonus', value: flankDmg });
    base.comboLabels.push(`FLANK +${flankDmg} DMG`);
  }
  // Ash-Captain command aura (+1 damage for adjacent enemy allies)
  if (attacker.faction === 'enemy') {
    const captainNear = state.units.some(
      (u) => u.alive && u.classKey === 'captain' && u.id !== attacker.id && manhattan(u, attacker) <= 2,
    );
    if (captainNear) {
      rawDamage += 1;
      base.damageFactors.push({ label: 'Captain Aura', value: 1 });
    }
  }

  const targetArmor = target ? Math.max(0, target.armor + (target.statuses.guarded ? 2 : 0) - (ability.pierce || 0)) : 0;
  base.armorMitigated = target ? Math.min(rawDamage, targetArmor) : 0;
  base.damage = Math.max(1, rawDamage - targetArmor);

  // Shove simulation
  if (ability.shoveDist && target) {
    base.shove = simulateShove(state, attacker, target, ability.shoveDist);
    base.bonusDamage += base.shove.bonusDamage;
    for (const tag of base.shove.summaryTags) base.comboLabels.push(tag);
  }

  // Splash cross (+ shape) for Cinder Flask
  if (ability.splashCross) {
    const offsets = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of offsets) {
      const sx = targetX + dx;
      const sy = targetY + dy;
      if (isPassableTile(state.map, sx, sy)) {
        base.splashTiles.push({ x: sx, y: sy });
      }
    }
  } else if (ability.coatsOil) {
    base.splashTiles.push({ x: targetX, y: targetY });
    if (isPassableTile(state.map, targetX + 1, targetY)) base.splashTiles.push({ x: targetX + 1, y: targetY });
  }

  // Oil chain ignition preview
  if (ability.ignitesOil) {
    const seeds = base.splashTiles.length > 0 ? base.splashTiles : [{ x: targetX, y: targetY }];
    const chainMap = new Map();
    for (const s of seeds) {
      const connected = findConnectedSurface(state.map, s.x, s.y, (t) => t.terrain === 'oil');
      for (const ct of connected) chainMap.set(tileKey(ct.x, ct.y), ct);
    }
    if (chainMap.size > 0) {
      base.chainTiles = [...chainMap.values()];
      base.comboLabels.push(`OIL CHAIN IGNITE ×${base.chainTiles.length}`);
      // Any unit on connected oil tiles takes oil chain burn!
      for (const ct of base.chainTiles) {
        const victim = getUnitAt(state, ct.x, ct.y);
        if (!victim) continue;
        if (target && victim.id === target.id) {
          base.bonusDamage += TACTICAL_MODIFIERS.oilChainDamage;
        } else {
          base.secondaryHits.push({
            unit: victim,
            damage: TACTICAL_MODIFIERS.oilChainDamage,
            reason: 'Oil Chain Ignite',
          });
        }
      }
    }
    // Splash hits on non-primary units
    for (const st of base.splashTiles) {
      const victim = getUnitAt(state, st.x, st.y);
      if (victim && (!target || victim.id !== target.id)) {
        const already = base.secondaryHits.find((h) => h.unit.id === victim.id);
        if (already) {
          already.damage += 3;
        } else {
          base.secondaryHits.push({ unit: victim, damage: 3, reason: 'Cinder Splash' });
        }
      }
    }
  }

  // Sluice Water lightning chain preview
  if (ability.shocksWater && targetTile.terrain === 'water') {
    const connectedWater = findConnectedSurface(state.map, targetX, targetY, (t) => t.terrain === 'water');
    base.chainTiles = connectedWater;
    const wetVictims = [];
    for (const wt of connectedWater) {
      const victim = getUnitAt(state, wt.x, wt.y);
      if (victim && victim.faction !== attacker.faction) {
        wetVictims.push(victim);
        if (!target || victim.id !== target.id) {
          base.secondaryHits.push({
            unit: victim,
            damage: TACTICAL_MODIFIERS.waterShockDamage,
            reason: 'Sluice Arc Chain',
          });
        }
      }
    }
    if (wetVictims.length > 0) {
      base.bonusDamage += TACTICAL_MODIFIERS.waterShockDamage;
      base.comboLabels.push(`WATER ARC ×${wetVictims.length} (+${TACTICAL_MODIFIERS.waterShockDamage})`);
    }
  }

  base.totalDamage = target ? base.damage + base.bonusDamage : 0;
  base.lethal = Boolean(target && base.totalDamage >= target.hp);
  base.missInfo = explainMissReason(base);

  // Add concrete coordinates to tooltip context
  base.coordLabel = tileCoordLabel(targetX, targetY);
  return base;
}
