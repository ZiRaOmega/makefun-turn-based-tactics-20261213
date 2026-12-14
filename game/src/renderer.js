// Procedural 2.5D tactical renderer: terraced board, crisp overlays, chain bursts, miss spotlight, victory board, and HUD.

import { CANVAS_HEIGHT, CANVAS_WIDTH, LAYOUT, PALETTE, TERRAIN_RULES } from './constants.js';
import { getActiveUnit } from './combat.js';
import { getTile, tileCoordLabel } from './map.js';
import { computeAbilityTargets, computeMoveReach, getUnitById, isFlanking, previewAction } from './tactics.js';

function roundRectPath(ctx, x, y, w, h, r = 6) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1.5) {
  roundRectPath(ctx, x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
}

function drawCornerBrackets(ctx, x, y, w, h, len, color, lineWidth = 2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(x, y + len); ctx.lineTo(x, y); ctx.lineTo(x + len, y);
  ctx.moveTo(x + w - len, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + len);
  ctx.moveTo(x, y + h - len); ctx.lineTo(x, y + h); ctx.lineTo(x + len, y + h);
  ctx.moveTo(x + w - len, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - len);
  ctx.stroke();
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function tileScreenRect(x, y, elevation = 1) {
  const lift = elevation * 5;
  const rx = LAYOUT.boardX + x * LAYOUT.tileW;
  const ry = LAYOUT.boardY + y * LAYOUT.tileH - lift;
  return { x: rx, y: ry, w: LAYOUT.tileW, h: LAYOUT.tileH, lift, cx: rx + LAYOUT.tileW / 2, cy: ry + LAYOUT.tileH / 2 };
}

function drawTerrainTile(ctx, map, tile, nowSec, victoryLit = false) {
  const rect = tileScreenRect(tile.x, tile.y, tile.elevation);
  const { x, y, w, h, lift } = rect;
  const south = getTile(map, tile.x, tile.y + 1);
  const east = getTile(map, tile.x + 1, tile.y);
  const southLift = south ? south.elevation * 5 : 0;
  const skirtH = Math.max(4, lift - southLift + (tile.elevation > 0 ? 6 : 2));

  if (tile.elevation > 0) {
    ctx.fillStyle = tile.elevation === 2 ? PALETTE.elev2Side : PALETTE.elev1Side;
    ctx.fillRect(x + 1, y + h - 3, w - 2, skirtH);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fillRect(x + 1, y + h + skirtH - 5, w - 2, 3);
  }
  if (east && east.elevation < tile.elevation) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(x + w - 2, y + 4, 4, h - 2);
  }

  const checker = (tile.x + tile.y) % 2 === 0;
  let fill = tile.elevation === 2 ? (checker ? PALETTE.elev2 : PALETTE.elev2Alt) : tile.elevation === 1 ? (checker ? PALETTE.elev1 : PALETTE.elev1Alt) : PALETTE.elev0;
  if (tile.terrain === 'water') fill = PALETTE.waterTop;
  else if (tile.terrain === 'bridge') fill = PALETTE.bridgeWood;

  ctx.fillStyle = fill;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);

  ctx.strokeStyle = tile.elevation === 2 ? 'rgba(255,252,240,0.52)' : 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x + 2, y + 2); ctx.lineTo(x + w - 2, y + 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(18, 26, 36, 0.32)';
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);

  if (tile.terrain === 'stone' || tile.terrain === 'beacon') {
    ctx.strokeStyle = 'rgba(62, 52, 38, 0.13)';
    ctx.beginPath();
    ctx.moveTo(x + 4, y + h * 0.52); ctx.lineTo(x + w - 4, y + h * 0.52);
    ctx.moveTo(x + w * (checker ? 0.36 : 0.64), y + 4); ctx.lineTo(x + w * (checker ? 0.36 : 0.64), y + h * 0.52);
    ctx.stroke();
  }

  if (tile.scorchMarks > 0 && tile.terrain !== 'fire') {
    ctx.fillStyle = 'rgba(22, 18, 16, 0.38)';
    ctx.beginPath(); ctx.ellipse(rect.cx, y + h * 0.54, w * 0.34, h * 0.24, 0.2, 0, Math.PI * 2); ctx.fill();
  }

  if (tile.terrain === 'water') {
    ctx.fillStyle = 'rgba(14, 42, 62, 0.28)';
    ctx.fillRect(x + 2, y + 2, w - 4, 8);
    ctx.strokeStyle = PALETTE.waterHi;
    ctx.lineWidth = 1.6;
    const wave = Math.sin(nowSec * 2.2 + tile.y * 0.9 + tile.x) * 3;
    for (let i = 0; i < 3; i++) {
      const wy = y + 17 + i * 19;
      ctx.beginPath(); ctx.moveTo(x + 11 + wave, wy); ctx.quadraticCurveTo(rect.cx + wave, wy - 4, x + w - 11 + wave, wy); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(188, 236, 255, 0.72)';
    ctx.font = 'bold 8.5px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('CANAL', x + 6, y + h - 6);
  } else if (tile.terrain === 'bridge') {
    ctx.fillStyle = PALETTE.bridgePlank;
    for (let px = x + 9; px < x + w - 6; px += 13) ctx.fillRect(px, y + 6, 3, h - 12);
    ctx.fillStyle = '#573c24';
    ctx.fillRect(x + 2, y + 3, w - 4, 5);
    ctx.fillRect(x + 2, y + h - 8, w - 4, 5);
  } else if (tile.terrain === 'oil') {
    ctx.fillStyle = '#1b1a22';
    ctx.beginPath();
    ctx.ellipse(x + w * 0.48, y + h * 0.54, w * 0.38, h * 0.31, -0.1, 0, Math.PI * 2);
    ctx.ellipse(x + w * 0.64, y + h * 0.44, w * 0.22, h * 0.2, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6c5d91'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = 'rgba(176, 152, 240, 0.36)';
    ctx.beginPath(); ctx.ellipse(x + w * 0.36, y + h * 0.44, w * 0.14, h * 0.07, -0.35, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#dfd0ff';
    ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('OIL', x + 7, y + h - 6);
  } else if (tile.terrain === 'fire') {
    const grad = ctx.createRadialGradient(rect.cx, rect.cy + 2, 4, rect.cx, rect.cy + 2, 36);
    grad.addColorStop(0, 'rgba(255, 162, 46, 0.42)');
    grad.addColorStop(1, 'rgba(255, 72, 24, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
    ctx.fillStyle = '#31150f';
    ctx.beginPath(); ctx.ellipse(rect.cx, y + h * 0.56, w * 0.4, h * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    const flick = Math.sin(nowSec * 9 + tile.x * 2 + tile.y) * 2.5;
    for (let i = -1; i <= 1; i++) {
      const fx = rect.cx + i * 15;
      const fy = y + h * 0.6;
      ctx.fillStyle = PALETTE.fireGlow;
      ctx.beginPath(); ctx.moveTo(fx - 10, fy + 5); ctx.quadraticCurveTo(fx - 4, fy - 18 + flick, fx, fy - 24 + flick);
      ctx.quadraticCurveTo(fx + 5, fy - 14 - flick, fx + 10, fy + 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath(); ctx.moveTo(fx - 5, fy + 3); ctx.quadraticCurveTo(fx, fy - 12 + flick, fx + 5, fy + 3); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#ffeb9e';
    ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('FIRE', x + 7, y + h - 6);
  } else if (tile.terrain === 'beacon') {
    const cx = rect.cx; const cy = rect.cy;
    if (victoryLit) {
      const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 46);
      halo.addColorStop(0, 'rgba(255, 246, 170, 0.92)');
      halo.addColorStop(0.55, 'rgba(255, 204, 64, 0.55)');
      halo.addColorStop(1, 'rgba(255, 190, 40, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
      ctx.strokeStyle = '#fff3a1'; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.arc(cx, cy, 28, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ffcf40'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffe875';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 22); ctx.lineTo(cx + 7, cy - 7); ctx.lineTo(cx + 22, cy);
      ctx.lineTo(cx + 7, cy + 7); ctx.lineTo(cx, cy + 22); ctx.lineTo(cx - 7, cy + 7);
      ctx.lineTo(cx - 22, cy); ctx.lineTo(cx - 7, cy - 7); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
    } else {
      ctx.strokeStyle = '#c49123'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(cx, cy, 19, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(242, 193, 78, 0.28)'; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx, cy - 15); ctx.lineTo(cx + 5, cy - 5); ctx.lineTo(cx + 15, cy);
      ctx.lineTo(cx + 5, cy + 5); ctx.lineTo(cx, cy + 15); ctx.lineTo(cx - 5, cy + 5);
      ctx.lineTo(cx - 15, cy); ctx.lineTo(cx - 5, cy - 5); ctx.closePath();
      ctx.fillStyle = 'rgba(218, 160, 38, 0.72)'; ctx.fill();
    }
    ctx.fillStyle = victoryLit ? '#452b00' : '#5c400d'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('+10%', x + 6, y + h - 6);
  } else if (tile.terrain === 'halfwall') {
    fillRoundRect(ctx, x + 8, y + 16, w - 16, h - 28, 4, '#989288', '#332f2b', 2);
    ctx.fillStyle = '#5c5750'; ctx.fillRect(x + 9, y + h - 22, w - 18, 10);
    ctx.fillStyle = '#b4aea2'; ctx.fillRect(x + 12, y + 19, 14, 6); ctx.fillRect(x + w - 26, y + 19, 14, 6);
    fillRoundRect(ctx, rect.cx - 24, y + 26, 48, 17, 4, 'rgba(15, 22, 32, 0.9)', '#b8cae0', 1.1);
    ctx.fillStyle = '#eef4fc'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('COV -20', rect.cx, y + 38);
  } else if (tile.terrain === 'pillar') {
    fillRoundRect(ctx, x + 7, y + 6, w - 14, h - 18, 5, '#817c73', '#292623', 2.2);
    ctx.fillStyle = '#504c46'; ctx.fillRect(x + 8, y + h - 22, w - 16, 12);
    ctx.fillStyle = '#a8a297'; ctx.fillRect(x + 12, y + 10, w - 24, 12);
    fillRoundRect(ctx, rect.cx - 25, y + 27, 50, 18, 4, 'rgba(15, 20, 30, 0.94)', '#ffd166', 1.3);
    ctx.fillStyle = '#ffd166'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('FULL -35', rect.cx, y + 39);
  } else if (tile.terrain === 'brazier') {
    const cx = rect.cx; const cy = rect.cy + 2;
    ctx.fillStyle = '#332c28'; ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#928176'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#ff6a26'; ctx.beginPath(); ctx.arc(cx, cy - 1, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe47d'; ctx.beginPath(); ctx.arc(cx, cy - 2, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#472a12'; ctx.font = 'bold 8.5px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('BRAZIER', cx, y + h - 5);
  }

  if (tile.elevation === 2 && tile.terrain !== 'pillar' && tile.terrain !== 'halfwall') {
    ctx.fillStyle = 'rgba(72, 52, 22, 0.72)';
    ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('▲2', x + w - 5, y + 12);
  }
}

function drawVictoryBeacons(ctx, state) {
  if (state.outcome?.status !== 'victory') return;
  for (let y = 0; y < state.map.rows; y++) {
    for (let x = 0; x < state.map.cols; x++) {
      const t = state.map.tiles[y][x];
      if (t.terrain !== 'beacon') continue;
      const r = tileScreenRect(x, y, t.elevation);
      ctx.save();
      const beam = ctx.createLinearGradient(r.cx, r.y - 42, r.cx, r.cy + 24);
      beam.addColorStop(0, 'rgba(255, 232, 110, 0)');
      beam.addColorStop(0.55, 'rgba(255, 220, 88, 0.42)');
      beam.addColorStop(1, 'rgba(255, 245, 168, 0.68)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(r.cx - 32, r.y - 38);
      ctx.lineTo(r.cx + 32, r.y - 38);
      ctx.lineTo(r.cx + 20, r.cy + 18);
      ctx.lineTo(r.cx - 20, r.cy + 18);
      ctx.closePath();
      ctx.fill();

      const burst = ctx.createRadialGradient(r.cx, r.cy, 6, r.cx, r.cy, 64);
      burst.addColorStop(0, 'rgba(255, 248, 185, 0.58)');
      burst.addColorStop(0.5, 'rgba(255, 206, 62, 0.3)');
      burst.addColorStop(1, 'rgba(255, 190, 40, 0)');
      ctx.fillStyle = burst;
      ctx.beginPath(); ctx.arc(r.cx, r.cy, 64, 0, Math.PI * 2); ctx.fill();

      const pillY = y < 4 ? r.y - 16 : r.y - 18;
      fillRoundRect(ctx, r.cx - 36, pillY, 72, 16, 4, 'rgba(30, 22, 6, 0.94)', '#ffe066', 1.4);
      ctx.fillStyle = '#ffe566'; ctx.font = '900 9px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('BEACON LIT', r.cx, pillY + 11);
      ctx.restore();
    }
  }
}

function drawUnitSilhouette(ctx, state, unit, tile, isActive) {
  const rect = tileScreenRect(unit.x, unit.y, tile.elevation);
  const cx = rect.cx;
  const cy = rect.cy - 2;
  const isPlayer = unit.faction === 'player';
  const isWin = state.outcome?.status === 'victory' && isPlayer;
  const main = isPlayer ? PALETTE.playerMain : PALETTE.enemyMain;
  const dark = isPlayer ? PALETTE.playerDark : PALETTE.enemyDark;
  const light = isPlayer ? PALETTE.playerLight : PALETTE.enemyLight;

  if (isWin) {
    const glow = ctx.createRadialGradient(cx, cy + 12, 4, cx, cy + 12, 34);
    glow.addColorStop(0, 'rgba(255, 228, 102, 0.52)');
    glow.addColorStop(1, 'rgba(255, 204, 52, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy + 12, 34, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = 'rgba(7, 11, 17, 0.45)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 18, 24, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = isActive || isWin ? '#ffe066' : light;
  ctx.lineWidth = isActive || isWin ? 3.2 : 1.9;
  ctx.beginPath(); ctx.ellipse(cx, cy + 17, 22, 8, 0, 0, Math.PI * 2); ctx.stroke();
  if (isActive || isWin) {
    ctx.strokeStyle = 'rgba(255, 224, 102, 0.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx, cy + 17, 27, 11, 0, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const ink = isPlayer ? '#0c1622' : '#18090a';

  if (unit.classKey === 'halberdier') {
    ctx.strokeStyle = '#e0e7f0'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(12, 15); ctx.lineTo(17, -23); ctx.stroke();
    ctx.fillStyle = '#eff5fb';
    ctx.beginPath(); ctx.moveTo(17, -23); ctx.lineTo(26, -14); ctx.lineTo(16, -7); ctx.closePath(); ctx.fill();
    fillRoundRect(ctx, -11, -9, 22, 23, 5, main, ink, 2);
    ctx.fillStyle = light; ctx.beginPath(); ctx.arc(0, -15, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.moveTo(-20, -9); ctx.lineTo(-4, -9); ctx.lineTo(-4, 9); ctx.lineTo(-12, 17); ctx.lineTo(-20, 9); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#daf0ff'; ctx.lineWidth = 1.8; ctx.stroke();
  } else if (unit.classKey === 'arbalest') {
    ctx.fillStyle = main;
    ctx.beginPath(); ctx.moveTo(0, -23); ctx.lineTo(13, 15); ctx.lineTo(-13, 15); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#f2d388'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-4, -2); ctx.lineTo(21, -2); ctx.stroke();
    ctx.strokeStyle = '#d9ebfc'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(13, -15); ctx.quadraticCurveTo(22, -2, 13, 11); ctx.stroke();
    ctx.fillStyle = '#fff2aa'; ctx.beginPath(); ctx.arc(22, -2, 3, 0, Math.PI * 2); ctx.fill();
  } else if (unit.classKey === 'pyromancer') {
    ctx.fillStyle = main;
    ctx.beginPath(); ctx.moveTo(-2, -23); ctx.lineTo(12, -8); ctx.lineTo(15, 15); ctx.lineTo(-15, 15); ctx.lineTo(-12, -8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#d9ae62'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(14, 15); ctx.lineTo(16, -15); ctx.stroke();
    ctx.fillStyle = '#ff6a26'; ctx.beginPath(); ctx.arc(16, -18, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe891'; ctx.beginPath(); ctx.arc(16, -18, 3.6, 0, Math.PI * 2); ctx.fill();
  } else if (unit.classKey === 'banneret') {
    ctx.strokeStyle = '#eddcb9'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-14, 15); ctx.lineTo(-14, -26); ctx.stroke();
    ctx.fillStyle = '#4ad0f7';
    ctx.beginPath(); ctx.moveTo(-13, -25); ctx.lineTo(7, -20); ctx.lineTo(0, -14); ctx.lineTo(7, -9); ctx.lineTo(-13, -7); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.stroke();
    fillRoundRect(ctx, -8, -8, 17, 22, 5, main, ink, 2);
    ctx.fillStyle = light; ctx.beginPath(); ctx.arc(1, -14, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#f2f7ff'; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(8, 2); ctx.quadraticCurveTo(22, -4, 22, -16); ctx.stroke();
  } else if (unit.classKey === 'ironclad') {
    fillRoundRect(ctx, -15, -10, 30, 25, 6, main, ink, 2.2);
    ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(0, -15, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#f5dac8'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-7, -19); ctx.lineTo(-14, -25); ctx.moveTo(7, -19); ctx.lineTo(14, -25); ctx.stroke();
    ctx.strokeStyle = '#cdd1da'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-16, 14); ctx.lineTo(-18, -14); ctx.stroke();
    fillRoundRect(ctx, -25, -20, 14, 11, 2, '#9fa8b5', ink, 1.8);
  } else if (unit.classKey === 'slinger') {
    ctx.fillStyle = main;
    ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(12, 15); ctx.lineTo(-12, 15); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = '#f2c380'; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.arc(-11, -1, 13, -Math.PI * 0.55, Math.PI * 0.55, true); ctx.stroke();
    ctx.strokeStyle = '#ffdfd9'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-12, -13); ctx.lineTo(-12, 11); ctx.stroke();
  } else if (unit.classKey === 'sapper') {
    fillRoundRect(ctx, 4, -12, 14, 20, 4, '#5c3f2a', ink, 2);
    fillRoundRect(ctx, -11, -8, 19, 22, 6, main, ink, 2);
    ctx.fillStyle = light; ctx.beginPath(); ctx.arc(-2, -14, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff8c2e'; ctx.beginPath(); ctx.arc(-16, -8, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe885'; ctx.beginPath(); ctx.arc(-16, -10, 3, 0, Math.PI * 2); ctx.fill();
  } else if (unit.classKey === 'lancer') {
    fillRoundRect(ctx, -10, -9, 20, 23, 5, main, ink, 2);
    ctx.fillStyle = light; ctx.beginPath(); ctx.arc(0, -14, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#ff988f'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(10, -27); ctx.stroke();
    ctx.strokeStyle = '#e6eaf2'; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(12, 13); ctx.lineTo(-20, -21); ctx.stroke();
  } else if (unit.classKey === 'captain') {
    fillRoundRect(ctx, -16, -11, 32, 26, 6, '#bd2626', ink, 2.4);
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath();
    ctx.moveTo(-10, -17); ctx.lineTo(-9, -27); ctx.lineTo(-3, -21); ctx.lineTo(0, -29);
    ctx.lineTo(3, -21); ctx.lineTo(9, -27); ctx.lineTo(10, -17); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = '#e0e7ef';
    ctx.beginPath(); ctx.moveTo(-18, -15); ctx.lineTo(-26, -7); ctx.lineTo(-18, 1); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(18, -15); ctx.lineTo(26, -7); ctx.lineTo(18, 1); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();

  const tagW = 74;
  const tagX = cx - tagW / 2;
  const tagY = rect.y + rect.h - 20;
  fillRoundRect(ctx, tagX, tagY, tagW, 18, 4, 'rgba(11, 17, 26, 0.92)', isActive || isWin ? '#ffe066' : 'rgba(255,255,255,0.22)', isActive || isWin ? 1.6 : 1);
  ctx.fillStyle = '#f5f2ea'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(unit.name.toUpperCase(), tagX + 4, tagY + 10);
  ctx.fillStyle = isPlayer ? '#8be0ff' : '#ff9e96'; ctx.textAlign = 'right';
  ctx.fillText(`${unit.hp}`, tagX + tagW - 4, tagY + 10);

  ctx.fillStyle = '#253142'; ctx.fillRect(tagX + 4, tagY + 12.5, tagW - 8, 3.8);
  ctx.fillStyle = isPlayer ? '#38b6ff' : '#ef564f';
  ctx.fillRect(tagX + 4, tagY + 12.5, Math.max(2, Math.round((unit.hp / unit.maxHp) * (tagW - 8))), 3.8);

  let badge = null;
  if (unit.statuses.stunned) badge = { text: 'STUN', bg: '#f7b93e', fg: '#141922' };
  else if (unit.statuses.burning > 0) badge = { text: 'BURN', bg: '#ff642e', fg: '#fff' };
  else if (unit.statuses.guarded) badge = { text: '+2 ARM', bg: '#2d9cdb', fg: '#fff' };
  else if (unit.statuses.focused) badge = { text: 'FOCUS', bg: '#ffd166', fg: '#141922' };
  else if (unit.faction === 'enemy' && state.units.some((p) => p.alive && p.faction === 'player' && isFlanking(state, p, unit))) {
    badge = { text: 'FLANKED', bg: 'rgba(242, 193, 78, 0.92)', fg: '#141922' };
  }
  if (badge) {
    fillRoundRect(ctx, rect.x + 3, rect.y + 3, 46, 14, 3, badge.bg);
    ctx.fillStyle = badge.fg; ctx.font = 'bold 8.5px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(badge.text, rect.x + 26, rect.y + 13);
  }
}

function drawFallenMarker(ctx, unit, tile) {
  const rect = tileScreenRect(unit.x, unit.y, tile.elevation);
  const cx = rect.cx;
  const cy = rect.cy - 2;
  ctx.save();
  ctx.fillStyle = 'rgba(42, 46, 54, 0.42)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 12, 22, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.78;
  fillRoundRect(ctx, cx - 14, cy - 8, 28, 18, 5, '#686f7a', '#262b33', 1.8);
  ctx.fillStyle = '#8b93a0';
  ctx.beginPath(); ctx.arc(cx, cy - 12, 7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#262b33'; ctx.lineWidth = 1.6; ctx.stroke();

  ctx.strokeStyle = '#c8cfd9'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy - 11); ctx.lineTo(cx + 12, cy + 11);
  ctx.moveTo(cx + 12, cy - 11); ctx.lineTo(cx - 12, cy + 11);
  ctx.stroke();

  fillRoundRect(ctx, cx - 30, rect.y + rect.h - 20, 60, 16, 4, 'rgba(30, 34, 42, 0.88)', '#7c8594', 1.1);
  ctx.fillStyle = '#c4ccd8'; ctx.font = 'bold 9.5px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`${unit.name.toUpperCase()} KO`, cx, rect.y + rect.h - 9);
  ctx.restore();
}

function drawArrow(ctx, x1, y1, x2, y2, color, width = 2.4, dashed = false) {
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width;
  if (dashed) ctx.setLineDash([7, 5]);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.setLineDash([]);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 10;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
  ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawBoardOverlays(ctx, state, activeUnit, reach, targets, preview) {
  for (const zone of state.overwatchZones) {
    for (const zt of zone.tiles) {
      const tile = getTile(state.map, zt.x, zt.y);
      if (!tile) continue;
      const r = tileScreenRect(zt.x, zt.y, tile.elevation);
      ctx.fillStyle = 'rgba(245, 184, 54, 0.14)';
      ctx.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
      ctx.save();
      ctx.beginPath(); ctx.rect(r.x + 4, r.y + 4, r.w - 8, r.h - 8); ctx.clip();
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.24)'; ctx.lineWidth = 1.2;
      for (let d = -r.h; d < r.w; d += 12) {
        ctx.beginPath(); ctx.moveTo(r.x + d, r.y + r.h); ctx.lineTo(r.x + d + r.h, r.y); ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = PALETTE.overwatchEdge; ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]); ctx.strokeRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8); ctx.setLineDash([]);
    }
    const centerTile = getTile(state.map, zone.centerX, zone.centerY);
    if (centerTile) {
      const cr = tileScreenRect(zone.centerX, zone.centerY, centerTile.elevation);
      fillRoundRect(ctx, cr.cx - 36, cr.y + 4, 72, 16, 4, 'rgba(26, 20, 8, 0.92)', '#ffd166', 1.2);
      ctx.fillStyle = '#ffd166'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('OVERWATCH', cr.cx, cr.y + 15);
    }
  }

  if (activeUnit && activeUnit.faction === 'player' && activeUnit.ap > 0 && !state.outcome) {
    for (const node of reach.tiles.values()) {
      const tile = getTile(state.map, node.x, node.y);
      const r = tileScreenRect(node.x, node.y, tile.elevation);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.13)';
      ctx.fillRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.36)'; ctx.lineWidth = 1;
      ctx.strokeRect(r.x + 4.5, r.y + 4.5, r.w - 9, r.h - 9);
      drawCornerBrackets(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 9, '#7dd3fc', 2);
    }

    const ability = activeUnit.abilities[state.selectedAbilityIndex] || activeUnit.abilities[0];
    const isSupport = ability.targetType === 'ally' || ability.targetType === 'self';
    for (const entry of targets.values()) {
      if (!entry.valid) continue;
      const tile = getTile(state.map, entry.x, entry.y);
      const r = tileScreenRect(entry.x, entry.y, tile.elevation);
      const isDirectFocus = entry.hasTarget || tile.terrain === 'oil' || ability.targetType !== 'any_tile';
      if (isDirectFocus) {
        ctx.fillStyle = isSupport ? 'rgba(72, 201, 146, 0.18)' : 'rgba(244, 92, 82, 0.18)';
        ctx.fillRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8);
        drawCornerBrackets(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 12, isSupport ? '#6df0b5' : '#ff7b72', 2.4);
      } else {
        ctx.fillStyle = 'rgba(244, 92, 82, 0.05)';
        ctx.fillRect(r.x + 5, r.y + 5, r.w - 10, r.h - 10);
        drawCornerBrackets(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 6, 'rgba(255, 138, 128, 0.5)', 1.3);
      }
    }
  }

  if (preview && preview.valid && preview.chainTiles.length > 0) {
    const isWater = Boolean(preview.ability.shocksWater);
    const fill = isWater ? 'rgba(72, 219, 251, 0.34)' : 'rgba(255, 108, 18, 0.5)';
    const edge = isWater ? '#72f0ff' : '#ffad33';
    for (const ct of preview.chainTiles) {
      const tile = getTile(state.map, ct.x, ct.y);
      const r = tileScreenRect(ct.x, ct.y, tile.elevation);
      ctx.fillStyle = fill; ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
      ctx.strokeStyle = edge; ctx.lineWidth = 3.2; ctx.strokeRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
    }
    ctx.save();
    ctx.strokeStyle = isWater ? '#99f7ff' : '#ffe266';
    ctx.lineWidth = 6.5; ctx.shadowColor = isWater ? '#42d9ff' : '#ff6200'; ctx.shadowBlur = 14;
    for (let i = 0; i < preview.chainTiles.length; i++) {
      for (let j = i + 1; j < preview.chainTiles.length; j++) {
        const a = preview.chainTiles[i];
        const b = preview.chainTiles[j];
        if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== 1) continue;
        const rA = tileScreenRect(a.x, a.y, a.elevation);
        const rB = tileScreenRect(b.x, b.y, b.elevation);
        ctx.beginPath(); ctx.moveTo(rA.cx, rA.cy); ctx.lineTo(rB.cx, rB.cy); ctx.stroke();
      }
    }
    ctx.restore();
  }

  if (preview && preview.valid && preview.zoneTiles.length > 0) {
    for (const zt of preview.zoneTiles) {
      const tile = getTile(state.map, zt.x, zt.y);
      const r = tileScreenRect(zt.x, zt.y, tile.elevation);
      ctx.fillStyle = 'rgba(245, 184, 54, 0.2)'; ctx.fillRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8);
      drawCornerBrackets(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 10, '#ffd166', 2);
    }
  }

  for (const enemy of state.units) {
    if (!enemy.alive || enemy.faction !== 'enemy' || !enemy.intent) continue;
    const fromTile = getTile(state.map, enemy.x, enemy.y);
    const toTile = getTile(state.map, enemy.intent.targetX, enemy.intent.targetY);
    if (!fromTile || !toTile) continue;
    const fromR = tileScreenRect(enemy.x, enemy.y, fromTile.elevation);
    const toR = tileScreenRect(enemy.intent.targetX, enemy.intent.targetY, toTile.elevation);
    drawArrow(ctx, fromR.cx, fromR.cy - 6, toR.cx, toR.cy - 6, enemy.intent.type === 'attack' ? 'rgba(244, 86, 76, 0.68)' : 'rgba(244, 174, 92, 0.44)', 1.9, true);
  }
}

function drawChainBurstBanner(ctx, state, preview) {
  if (!preview || !preview.valid || preview.chainTiles.length < 2) return;
  const isWater = Boolean(preview.ability.shocksWater);
  let sumX = 0;
  let sumY = 0;
  for (const ct of preview.chainTiles) {
    const t = getTile(state.map, ct.x, ct.y);
    const r = tileScreenRect(ct.x, ct.y, t ? t.elevation : 1);
    sumX += r.cx;
    sumY += r.cy;
  }
  const cx = sumX / preview.chainTiles.length;
  const cy = sumY / preview.chainTiles.length;

  ctx.save();
  const aura = ctx.createRadialGradient(cx, cy, 18, cx, cy, 152);
  if (isWater) {
    aura.addColorStop(0, 'rgba(130, 245, 255, 0.68)');
    aura.addColorStop(0.55, 'rgba(38, 184, 245, 0.32)');
    aura.addColorStop(1, 'rgba(20, 110, 210, 0)');
  } else {
    aura.addColorStop(0, 'rgba(255, 224, 92, 0.78)');
    aura.addColorStop(0.45, 'rgba(255, 116, 20, 0.56)');
    aura.addColorStop(1, 'rgba(255, 52, 8, 0)');
  }
  ctx.fillStyle = aura;
  ctx.beginPath(); ctx.arc(cx, cy, 152, 0, Math.PI * 2); ctx.fill();

  const spikes = 16;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const ang = (i * Math.PI) / spikes - Math.PI / 2;
    const rad = i % 2 === 0 ? (i % 4 === 0 ? 116 : 96) : 58;
    const px = cx + Math.cos(ang) * rad;
    const py = cy + Math.sin(ang) * rad * 0.72;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = isWater ? 'rgba(56, 214, 255, 0.45)' : 'rgba(255, 108, 18, 0.62)';
  ctx.fill();
  ctx.strokeStyle = isWater ? '#b8faff' : '#ffe878';
  ctx.lineWidth = 3.2;
  ctx.stroke();

  const count = preview.chainTiles.length;
  const label = isWater ? `SHOCK ×${count}` : `CHAIN ×${count}`;
  const sub = isWater ? 'ARC WATER · +3 DMG EACH' : 'OIL EXPLOSION · +4 DMG EACH';
  const rw = 236;
  const rh = 66;
  const rx = Math.max(LAYOUT.boardX + 10, Math.min(LAYOUT.boardX + LAYOUT.dockW - rw - 10, cx - rw / 2));
  const ry = Math.max(LAYOUT.boardY + 6, cy - rh / 2 + 2);

  fillRoundRect(ctx, rx - 4, ry - 4, rw + 8, rh + 8, 12, isWater ? '#0e78a8' : '#e8510e', isWater ? '#b8faff' : '#ffe878', 3);
  fillRoundRect(ctx, rx, ry, rw, rh, 9, 'rgba(22, 11, 6, 0.94)', isWater ? '#6cecff' : '#ff9f2e', 2.4);

  ctx.textAlign = 'center';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#1d0903';
  ctx.strokeText(label, rx + rw / 2, ry + 39);
  ctx.fillStyle = isWater ? '#a6f6ff' : '#ffe45e';
  ctx.fillText(label, rx + rw / 2, ry + 39);

  ctx.fillStyle = '#fff3db';
  ctx.font = '800 11.5px system-ui, sans-serif';
  ctx.fillText(sub, rx + rw / 2, ry + 57);
  ctx.restore();
}

function drawMissSpotlightPass(ctx, state, activeUnit, nowSec) {
  const missFx = state.effects.find((fx) => fx.kind === 'miss_shot');
  if (!missFx) return;

  ctx.save();
  fillRoundRect(ctx, LAYOUT.boardX - 18, LAYOUT.boardY - 21, LAYOUT.dockW + 24, 631, 10, 'rgba(7, 11, 18, 0.62)');

  const focusCoords = [
    { x: missFx.fromX, y: missFx.fromY, rim: '#7dd3fc' },
    { x: missFx.blockerX, y: missFx.blockerY, rim: '#ffd166' },
    { x: missFx.toX, y: missFx.toY, rim: '#ff4d42' },
  ];
  const seen = new Set();
  for (const fc of focusCoords) {
    const key = `${fc.x},${fc.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const tile = getTile(state.map, fc.x, fc.y);
    if (!tile) continue;
    drawTerrainTile(ctx, state.map, tile, nowSec, false);
    const r = tileScreenRect(tile.x, tile.y, tile.elevation);
    ctx.strokeStyle = fc.rim;
    ctx.lineWidth = 3;
    ctx.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
  }

  for (const unit of state.units) {
    if (!unit.alive) continue;
    const isSpotlightUnit =
      (unit.x === missFx.fromX && unit.y === missFx.fromY) ||
      (unit.x === missFx.toX && unit.y === missFx.toY);
    if (!isSpotlightUnit) continue;
    const tile = getTile(state.map, unit.x, unit.y);
    if (tile) drawUnitSilhouette(ctx, state, unit, tile, activeUnit && unit.id === activeUnit.id);
  }
  ctx.restore();
}

function drawMissArcEffect(ctx, state, fx) {
  const fTile = getTile(state.map, fx.fromX, fx.fromY);
  const tTile = getTile(state.map, fx.toX, fx.toY);
  if (!fTile || !tTile) return;
  const fR = tileScreenRect(fx.fromX, fx.fromY, fTile.elevation);
  const tR = tileScreenRect(fx.toX, fx.toY, tTile.elevation);
  const bTile = getTile(state.map, fx.blockerX, fx.blockerY) || tTile;
  const bR = tileScreenRect(bTile.x, bTile.y, bTile.elevation);

  const sx = fR.cx;
  const sy = fR.cy - 12;
  const ex = tR.cx;
  const ey = tR.cy - 14;
  const cpx = (sx + ex) / 2;
  const cpy = Math.min(sy, ey) - 72;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 56, 48, 0.38)';
  ctx.lineWidth = 18;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cpx, cpy, ex, ey); ctx.stroke();

  ctx.strokeStyle = '#ff3830';
  ctx.lineWidth = 8.5;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cpx, cpy, ex, ey); ctx.stroke();

  ctx.strokeStyle = '#ffc7c2';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cpx, cpy, ex, ey); ctx.stroke();

  const ang = Math.atan2(ey - cpy, ex - cpx);
  const head = 20;
  ctx.fillStyle = '#ff3830';
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - head * Math.cos(ang - 0.45), ey - head * Math.sin(ang - 0.45));
  ctx.lineTo(ex - head * Math.cos(ang + 0.45), ey - head * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();

  const sparkX = fR.cx < bR.cx ? bR.x + 12 : bR.x + bR.w - 12;
  const sparkY = bR.cy - 10;
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    ctx.beginPath();
    ctx.moveTo(sparkX + Math.cos(a) * 5, sparkY + Math.sin(a) * 5);
    ctx.lineTo(sparkX + Math.cos(a) * 18, sparkY + Math.sin(a) * 18);
    ctx.stroke();
  }

  ctx.strokeStyle = '#ff4238';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(tR.cx - 18, tR.cy - 22); ctx.lineTo(tR.cx + 18, tR.cy + 14);
  ctx.moveTo(tR.cx + 18, tR.cy - 22); ctx.lineTo(tR.cx - 18, tR.cy + 14);
  ctx.stroke();
  ctx.restore();
}

function drawEffectsAndPreview(ctx, state, activeUnit, preview) {
  for (const fx of state.effects) {
    if (fx.kind === 'miss_shot') {
      drawMissArcEffect(ctx, state, fx);
      continue;
    }
    const fTile = getTile(state.map, fx.fromX, fx.fromY);
    const tTile = getTile(state.map, fx.toX, fx.toY);
    if (!fTile || !tTile) continue;
    const fR = tileScreenRect(fx.fromX, fx.fromY, fTile.elevation);
    const tR = tileScreenRect(fx.toX, fx.toY, tTile.elevation);
    if (fx.kind === 'shove_arrow') {
      drawArrow(ctx, fR.cx, fR.cy - 2, tR.cx, tR.cy - 2, '#ffd166', 4.4, false);
    } else {
      drawArrow(ctx, fR.cx, fR.cy - 8, tR.cx, tR.cy - 8, fx.color || '#ffd166', 3, false);
    }
  }

  if (preview && preview.valid && activeUnit && !state.outcome) {
    const aTile = getTile(state.map, activeUnit.x, activeUnit.y);
    const tTile = getTile(state.map, preview.targetX, preview.targetY);
    if (aTile && tTile && (preview.targetX !== activeUnit.x || preview.targetY !== activeUnit.y)) {
      const aR = tileScreenRect(activeUnit.x, activeUnit.y, aTile.elevation);
      const tR = tileScreenRect(preview.targetX, preview.targetY, tTile.elevation);
      const rayColor = preview.chainTiles.length > 0 ? '#ffad42' : preview.hitChance < 55 ? '#ff645a' : '#ffe066';
      drawArrow(ctx, aR.cx, aR.cy - 10, tR.cx, tR.cy - 10, rayColor, 3.2, true);

      if (preview.los?.blockerTile) {
        const bt = getTile(state.map, preview.los.blockerTile.x, preview.los.blockerTile.y);
        if (bt) {
          const br = tileScreenRect(bt.x, bt.y, bt.elevation);
          drawCornerBrackets(ctx, br.x + 3, br.y + 3, br.w - 6, br.h - 6, 12, '#ff645a', 2.4);
        }
      }

      if (preview.shove && preview.shove.movedTiles > 0) {
        const endTile = getTile(state.map, preview.shove.endX, preview.shove.endY);
        const eR = tileScreenRect(preview.shove.endX, preview.shove.endY, endTile.elevation);
        drawArrow(ctx, tR.cx, tR.cy, eR.cx, eR.cy, '#ffd166', 3.6, false);
      }

      drawChainBurstBanner(ctx, state, preview);

      const mainLine = preview.target
        ? `${preview.totalDamage} DMG · ${preview.hitChance}% HIT${preview.lethal ? ' · LETHAL!' : ''}`
        : `${preview.ability.name.toUpperCase()} · ${preview.hitChance}%`;
      const subLine = preview.comboLabels.length > 0
        ? preview.comboLabels.slice(0, 2).join(' · ')
        : preview.factors.filter((f) => f.code !== 'base').slice(0, 2).map((f) => `${f.shortLabel} ${f.value >= 0 ? '+' : ''}${f.value}%`).join(' · ') || 'CLEAN SIGHTLINE';

      ctx.font = '900 15px system-ui, sans-serif';
      const w1 = ctx.measureText(mainLine).width;
      ctx.font = 'bold 11px system-ui, sans-serif';
      const w2 = ctx.measureText(subLine).width;
      const boxW = Math.max(w1, w2) + 34;
      const boxH = 48;

      const hasNearbySticky = state.callouts.some((c) => c.sticky && Math.abs(c.x - preview.targetX) <= 1 && Math.abs(c.y - preview.targetY) <= 1);
      const anchorX = hasNearbySticky ? (aR.cx + tR.cx) / 2 - 92 : tR.cx;
      const bx = Math.max(LAYOUT.boardX + 8, Math.min(LAYOUT.boardX + LAYOUT.dockW - boxW - 8, anchorX - boxW / 2));
      const by = Math.max(LAYOUT.boardY + 4, tR.y - boxH - (hasNearbySticky ? 16 : 8));

      fillRoundRect(ctx, bx, by, boxW, boxH, 7, 'rgba(10, 15, 24, 0.96)', rayColor, 2.5);
      ctx.fillStyle = rayColor; ctx.fillRect(bx + 2, by + 6, 4.5, boxH - 12);
      ctx.fillStyle = preview.lethal ? '#ffd166' : '#ffffff';
      ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(mainLine, bx + boxW / 2 + 2, by + 20);
      ctx.fillStyle = preview.chainTiles.length > 0 ? '#ffc066' : '#9ee0ff';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.fillText(subLine, bx + boxW / 2 + 2, by + 39);
    }
  }

  for (const c of state.callouts) {
    const tile = getTile(state.map, c.x, c.y);
    if (!tile) continue;
    const r = tileScreenRect(c.x, c.y, tile.elevation);

    if (c.kind === 'miss') {
      const bw = 236;
      const bh = 74;
      const bx = Math.max(LAYOUT.boardX + 10, Math.min(LAYOUT.boardX + LAYOUT.dockW - bw - 10, r.cx - bw / 2));
      const by = Math.min(LAYOUT.boardY + 8 * LAYOUT.tileH - bh - 12, r.y + r.h + 8);
      fillRoundRect(ctx, bx - 4, by - 4, bw + 8, bh + 8, 11, '#b81d18', '#ff9d96', 2.6);
      fillRoundRect(ctx, bx, by, bw, bh, 8, 'rgba(20, 7, 9, 0.96)', '#ff4238', 3);
      ctx.textAlign = 'center';
      ctx.font = '900 36px system-ui, sans-serif';
      ctx.fillStyle = '#ff5247';
      ctx.fillText('MISS', bx + bw / 2 - 36, by + 40);
      ctx.font = '900 20px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      const pct = c.text.match(/\(\d+%\)/)?.[0] || '';
      ctx.fillText(pct, bx + bw / 2 + 54, by + 37);
      if (c.subtext) {
        ctx.fillStyle = '#ffd6d1';
        ctx.font = '800 11.5px system-ui, sans-serif';
        ctx.fillText(c.subtext, bx + bw / 2, by + 62);
      }
      continue;
    }

    const hasSub = Boolean(c.subtext);
    ctx.font = '900 13.5px system-ui, sans-serif';
    const w1 = ctx.measureText(c.text).width;
    ctx.font = 'bold 10px system-ui, sans-serif';
    const w2 = hasSub ? ctx.measureText(c.subtext).width : 0;
    const bw = Math.max(w1, w2) + 28;
    const bh = hasSub ? 44 : 26;
    const bx = Math.max(LAYOUT.boardX + 8, Math.min(LAYOUT.boardX + LAYOUT.dockW - bw - 8, r.cx - bw / 2));
    const by = Math.max(LAYOUT.boardY + 4, r.y - bh - 4 + (c.offsetY || 0));

    fillRoundRect(ctx, bx, by, bw, bh, 7, 'rgba(11, 16, 25, 0.96)', c.color || '#ffd166', 2.4);
    ctx.fillStyle = c.color || '#ffd166';
    ctx.font = '900 13.5px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(c.text, bx + bw / 2, by + 18);
    if (hasSub) {
      ctx.fillStyle = '#f5efe5'; ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.fillText(c.subtext, bx + bw / 2, by + 35);
    }
  }
}

function drawBoardRuler(ctx) {
  ctx.fillStyle = '#7e93b0';
  ctx.font = 'bold 9.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let x = 0; x < 10; x++) {
    ctx.fillText(String.fromCharCode(65 + x), LAYOUT.boardX + x * LAYOUT.tileW + LAYOUT.tileW / 2, LAYOUT.boardY - 12);
  }
  ctx.textAlign = 'right';
  for (let y = 0; y < 8; y++) {
    ctx.fillText(String(y + 1), LAYOUT.boardX - 9, LAYOUT.boardY + y * LAYOUT.tileH + LAYOUT.tileH / 2 + 3);
  }
}

function drawBoardLegend(ctx) {
  const { legendX, legendY, legendW, legendH } = LAYOUT;
  fillRoundRect(ctx, legendX, legendY, legendW, legendH, 5, '#131c29', '#3a4d68', 1.2);

  const cy = legendY + legendH / 2 + 0.5;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  let x = legendX + 14;
  ctx.fillStyle = '#9bb2cf';
  ctx.font = '800 16px system-ui, sans-serif';
  ctx.fillText('MARKS:', x, cy);
  x += ctx.measureText('MARKS:').width + 18;

  const items = [
    { kind: 'elev', text: '▲2 High +15%', color: '#f2e8d2' },
    { kind: 'half', text: 'COV -20 Cover', color: '#dbe7f5' },
    { kind: 'full', text: 'FULL -35 Full Cover', color: '#ffd166' },
    { kind: 'fire', text: 'FIRE 3 DMG', color: '#ffae66' },
    { kind: 'oil', text: 'OIL Chain', color: '#d8c8ff' },
    { kind: 'beacon', text: '+10% Vantage', color: '#f7d778' },
  ];

  ctx.font = 'bold 16px system-ui, sans-serif';
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === 'elev') {
      fillRoundRect(ctx, x, cy - 8, 16, 16, 3, PALETTE.elev2, PALETTE.elev2Side, 1.5);
    } else if (it.kind === 'half') {
      fillRoundRect(ctx, x, cy - 8, 16, 16, 3, '#989288', '#b8cae0', 1.5);
    } else if (it.kind === 'full') {
      fillRoundRect(ctx, x, cy - 8, 16, 16, 3, '#726d64', '#ffd166', 1.8);
    } else if (it.kind === 'fire') {
      ctx.fillStyle = '#ff6426';
      ctx.beginPath(); ctx.arc(x + 8, cy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath(); ctx.arc(x + 8, cy, 4, 0, Math.PI * 2); ctx.fill();
    } else if (it.kind === 'oil') {
      ctx.fillStyle = '#1b1a22';
      ctx.beginPath(); ctx.arc(x + 8, cy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#9b87d1'; ctx.lineWidth = 1.8; ctx.stroke();
    } else if (it.kind === 'beacon') {
      ctx.fillStyle = '#f2c14e';
      ctx.beginPath();
      ctx.moveTo(x + 8, cy - 8); ctx.lineTo(x + 11, cy - 3); ctx.lineTo(x + 16, cy);
      ctx.lineTo(x + 11, cy + 3); ctx.lineTo(x + 8, cy + 8); ctx.lineTo(x + 5, cy + 3);
      ctx.lineTo(x, cy); ctx.lineTo(x + 5, cy - 3); ctx.closePath(); ctx.fill();
    }
    x += 22;
    ctx.fillStyle = it.color;
    ctx.fillText(it.text, x, cy);
    x += ctx.measureText(it.text).width + 26;
  }

  ctx.restore();
}

function drawTopRibbon(ctx, state, activeUnit, hitboxes, soundMuted) {
  ctx.fillStyle = '#121a25';
  ctx.fillRect(0, 0, CANVAS_WIDTH, LAYOUT.topBarH);
  ctx.fillStyle = PALETTE.borderMuted;
  ctx.fillRect(0, LAYOUT.topBarH - 1, CANVAS_WIDTH, 1);

  ctx.fillStyle = '#f2c14e';
  ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('CINDERCREST TACTICS', 22, 26);
  ctx.fillStyle = PALETTE.textSub; ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText(`${state.map.name.toUpperCase()} · 10×8`, 22, 45);

  const stripX = 276;
  ctx.fillStyle = PALETTE.textDim; ctx.font = 'bold 9px system-ui, sans-serif';
  ctx.fillText('TURN ORDER', stripX, 14);

  const livingOrder = state.turnOrder.map((id) => getUnitById(state, id)).filter((u) => u && u.alive);
  let cx = stripX;
  for (let i = 0; i < Math.min(livingOrder.length, 8); i++) {
    const unit = livingOrder[i];
    const isAct = activeUnit && unit.id === activeUnit.id;
    const chipW = isAct ? 92 : 76;
    const isPlayer = unit.faction === 'player';
    const bg = isAct ? (isPlayer ? '#1f4f75' : '#6e211f') : unit.actedThisRound ? '#171f2b' : '#1d2737';
    const edge = isAct ? '#ffd166' : isPlayer ? '#3282b8' : '#b83f3a';
    fillRoundRect(ctx, cx, 18, chipW, 38, 6, bg, edge, isAct ? 2.2 : 1.2);
    ctx.fillStyle = isAct ? '#ffd166' : isPlayer ? '#8be0ff' : '#ff9e96';
    ctx.font = 'bold 10.5px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}.${unit.name.toUpperCase()}`, cx + 6, 33);
    ctx.fillStyle = PALETTE.textSub; ctx.font = '600 9.5px system-ui, sans-serif';
    ctx.fillText(isAct ? `AP ${unit.ap}/${unit.maxAp}` : `${unit.hp}HP · ${unit.shortTag}`, cx + 6, 48);
    cx += chipW + 5;
  }

  const enemiesLeft = state.units.filter((u) => u.alive && u.faction === 'enemy').length;
  const totalEnemies = state.units.filter((u) => u.faction === 'enemy').length;

  fillRoundRect(ctx, 976, 11, 106, 40, 7, '#1d2738', '#f2c14e', 1.6);
  ctx.fillStyle = '#f2c14e'; ctx.font = 'bold 9.5px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('SIEGE CLOCK', 1029, 25);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(`TURN ${state.turn}/${state.maxTurns}`, 1029, 44);

  fillRoundRect(ctx, 1090, 11, 96, 40, 7, '#291c22', '#e04f47', 1.6);
  ctx.fillStyle = '#ff9e96'; ctx.font = 'bold 9.5px system-ui, sans-serif';
  ctx.fillText('ASHBOUND', 1138, 25);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(`${enemiesLeft}/${totalEnemies} LEFT`, 1138, 44);

  const muteRect = { x: 1194, y: 11, w: 66, h: 40 };
  fillRoundRect(ctx, muteRect.x, muteRect.y, muteRect.w, muteRect.h, 7, '#1d2738', PALETTE.borderBright, 1.2);
  ctx.fillStyle = soundMuted ? '#8c99ad' : '#8be0ff'; ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillText(soundMuted ? 'SFX OFF' : 'SFX ON', muteRect.x + 33, muteRect.y + 24);
  hitboxes.push({ ...muteRect, action: () => hitboxes.onToggleMute() });
}

function drawBottomDock(ctx, state, activeUnit, hitboxes) {
  const { dockX, dockY, dockW, dockH } = LAYOUT;
  fillRoundRect(ctx, dockX, dockY, dockW, dockH, 8, PALETTE.bgPanel, PALETTE.borderMuted, 1.5);
  if (!activeUnit) return;

  const tile = getTile(state.map, activeUnit.x, activeUnit.y);
  const isPlayer = activeUnit.faction === 'player';

  fillRoundRect(ctx, dockX + 8, dockY + 8, 184, dockH - 16, 6, PALETTE.bgCard, isPlayer ? PALETTE.playerMain : PALETTE.enemyMain, 1.6);
  ctx.fillStyle = isPlayer ? '#8be0ff' : '#ff9e96'; ctx.font = '800 13.5px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`${activeUnit.name.toUpperCase()} · ${activeUnit.role}`, dockX + 16, dockY + 27);
  ctx.fillStyle = PALETTE.textMain; ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText(`HP ${activeUnit.hp}/${activeUnit.maxHp} · ARM ${activeUnit.armor} · AP ${activeUnit.ap}/${activeUnit.maxAp}`, dockX + 16, dockY + 45);
  ctx.fillStyle = '#f2c14e'; ctx.font = '600 10px system-ui, sans-serif';
  ctx.fillText(`ELEV ${tile?.elevation ?? 1} · ${TERRAIN_RULES[tile?.terrain || 'stone'].label}`, dockX + 16, dockY + 60);

  const cardX0 = dockX + 200;
  const cardW = 148;
  for (let i = 0; i < Math.min(3, activeUnit.abilities.length); i++) {
    const ab = activeUnit.abilities[i];
    const cx = cardX0 + i * (cardW + 8);
    const cy = dockY + 8;
    const ch = dockH - 16;
    const selected = isPlayer && state.selectedAbilityIndex === i;
    const canAfford = isPlayer && activeUnit.ap >= ab.apCost && !state.outcome;
    fillRoundRect(ctx, cx, cy, cardW, ch, 6, selected ? '#263c57' : PALETTE.bgCard, selected ? '#ffd166' : canAfford ? PALETTE.borderBright : '#283344', selected ? 2.2 : 1.2);
    ctx.fillStyle = selected ? '#ffd166' : '#8be0ff'; ctx.font = 'bold 11.5px system-ui, sans-serif';
    ctx.fillText(`[${ab.hotkey}] ${ab.name}`, cx + 8, cy + 20);
    ctx.fillStyle = PALETTE.textSub; ctx.font = '600 10px system-ui, sans-serif';
    const rangeTxt = ab.maxRange === 0 ? 'SELF' : `RNG ${ab.minRange}-${ab.maxRange}`;
    const dmgTxt = ab.baseDamage > 0 ? `DMG ${ab.baseDamage}` : ab.healAmount ? `HEAL ${ab.healAmount}` : 'UTILITY';
    ctx.fillText(`${rangeTxt} · ${dmgTxt} · ${ab.apCost}AP`, cx + 8, cy + 37);
    ctx.fillStyle = PALETTE.textDim; ctx.font = '600 9.5px system-ui, sans-serif';
    const tag = ab.shoveDist ? 'SHOVE + COLLISION' : ab.ignitesOil ? 'IGNITES OIL CHAIN' : ab.shocksWater ? 'ARCS IN WATER' : ab.targetType === 'tile_zone' ? 'REACTION ZONE' : 'TACTICAL STRIKE';
    ctx.fillText(tag, cx + 8, cy + 51);
    const idx = i;
    hitboxes.push({ x: cx, y: cy, w: cardW, h: ch, action: () => hitboxes.onSelectAbility(idx) });
  }

  const btnX = dockX + 668;
  const endBtn = { x: btnX, y: dockY + 8, w: 144, h: 32 };
  fillRoundRect(ctx, endBtn.x, endBtn.y, endBtn.w, endBtn.h, 6, '#234a6e', '#66ccff', 1.6);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 11.5px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('END TURN [SPACE]', endBtn.x + endBtn.w / 2, endBtn.y + 20);
  hitboxes.push({ ...endBtn, action: () => hitboxes.onEndTurn() });

  const waitBtn = { x: btnX, y: dockY + 44, w: 69, h: 22 };
  fillRoundRect(ctx, waitBtn.x, waitBtn.y, waitBtn.w, waitBtn.h, 5, PALETTE.bgCard, PALETTE.borderBright, 1);
  ctx.fillStyle = PALETTE.textSub; ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.fillText('WAIT [Q]', waitBtn.x + waitBtn.w / 2, waitBtn.y + 15);
  hitboxes.push({ ...waitBtn, action: () => hitboxes.onWaitTurn() });

  const resetBtn = { x: btnX + 75, y: dockY + 44, w: 69, h: 22 };
  fillRoundRect(ctx, resetBtn.x, resetBtn.y, resetBtn.w, resetBtn.h, 5, PALETTE.bgCard, PALETTE.borderBright, 1);
  ctx.fillStyle = PALETTE.textSub;
  ctx.fillText('RESET [R]', resetBtn.x + resetBtn.w / 2, resetBtn.y + 15);
  hitboxes.push({ ...resetBtn, action: () => hitboxes.onRestart() });
}

function drawFactorPills(ctx, factors, startX, startY, maxRightX) {
  ctx.textAlign = 'left';
  let fx = startX;
  let fy = startY;
  for (const f of factors.slice(0, 4)) {
    const txt = f.code === 'base' ? `Base ${f.value}%` : `${f.shortLabel} ${f.value >= 0 ? '+' : ''}${f.value}%`;
    ctx.font = 'bold 10px system-ui, sans-serif';
    const pw = ctx.measureText(txt).width + 12;
    if (fx + pw > maxRightX) { fx = startX; fy += 20; }
    const pbg = f.kind === 'good' ? 'rgba(76, 217, 149, 0.22)' : f.kind === 'bad' ? 'rgba(255, 100, 90, 0.25)' : 'rgba(130, 150, 175, 0.2)';
    const pfg = f.kind === 'good' ? '#7cf2b7' : f.kind === 'bad' ? '#ff9d96' : '#cbd6e6';
    fillRoundRect(ctx, fx, fy - 11, pw, 17, 4, pbg);
    ctx.fillStyle = pfg;
    ctx.fillText(txt, fx + 6, fy + 1);
    fx += pw + 5;
  }
}

function drawRightPanel(ctx, state, activeUnit, preview) {
  const { panelX, panelY, panelW, panelH } = LAYOUT;
  fillRoundRect(ctx, panelX, panelY, panelW, panelH, 8, PALETTE.bgPanel, PALETTE.borderMuted, 1.5);

  const card1Y = panelY + 10;
  const card1H = 148;
  const last = state.lastAction;
  const accent = last.kind === 'miss' ? PALETTE.missRed : last.kind === 'combo' ? '#ff942e' : last.kind === 'overwatch' ? '#ffd166' : last.kind === 'support' ? PALETTE.goodGreen : '#66ccff';

  fillRoundRect(ctx, panelX + 10, card1Y, panelW - 20, card1H, 7, PALETTE.bgCard, accent, 1.8);
  fillRoundRect(ctx, panelX + 18, card1Y + 8, 126, 18, 4, accent);
  ctx.fillStyle = '#0e141d'; ctx.font = '800 10px system-ui, sans-serif'; ctx.textAlign = 'center';
  const badgeText = last.kind === 'miss' ? 'MISSED — WHY' : last.kind === 'combo' ? 'CHAIN COMBO' : last.kind === 'overwatch' ? 'OVERWATCH HIT' : 'LAST ACTION';
  ctx.fillText(badgeText, panelX + 81, card1Y + 21);

  ctx.fillStyle = PALETTE.textDim; ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(`TURN ${last.turn || state.turn}`, panelX + panelW - 18, card1Y + 21);

  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left';
  wrapText(ctx, last.headline, panelW - 38).slice(0, 2).forEach((ln, idx) => ctx.fillText(ln, panelX + 18, card1Y + 44 + idx * 15));

  ctx.fillStyle = last.kind === 'miss' ? '#ffb3ae' : PALETTE.textSub; ctx.font = '600 11px system-ui, sans-serif';
  wrapText(ctx, `WHY: ${last.why}`, panelW - 38).slice(0, 2).forEach((ln, idx) => ctx.fillText(ln, panelX + 18, card1Y + 78 + idx * 14));

  fillRoundRect(ctx, panelX + 16, card1Y + 108, panelW - 32, 32, 5, 'rgba(242, 193, 78, 0.13)', 'rgba(242, 193, 78, 0.45)', 1);
  ctx.fillStyle = '#ffd97d'; ctx.font = 'bold 10.5px system-ui, sans-serif';
  wrapText(ctx, `NEXT: ${last.advice}`, panelW - 46).slice(0, 2).forEach((ln, idx) => ctx.fillText(ln, panelX + 22, card1Y + 121 + idx * 13));

  const card2Y = card1Y + card1H + 10;
  const card2H = 138;
  const showMissBreakdown = (!preview || !preview.valid) && last.kind === 'miss' && last.missBreakdown;
  fillRoundRect(ctx, panelX + 10, card2Y, panelW - 20, card2H, 7, PALETTE.bgCardAlt, preview && preview.valid ? '#ffd166' : showMissBreakdown ? PALETTE.missRed : PALETTE.borderMuted, 1.6);

  if (preview && preview.valid && preview.ability) {
    ctx.fillStyle = '#ffd166'; ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    const tgtLabel = preview.target ? `${preview.target.name.toUpperCase()} (${preview.target.hp}/${preview.target.maxHp} HP)` : preview.coordLabel;
    ctx.fillText(`PREVIEW: ${preview.ability.name.toUpperCase()} → ${tgtLabel}`, panelX + 18, card2Y + 20);

    fillRoundRect(ctx, panelX + 18, card2Y + 29, 108, 42, 6, '#141d29', preview.hitChance < 55 ? '#ff645a' : '#4cd995', 1.4);
    ctx.fillStyle = preview.hitChance < 55 ? '#ff8b83' : '#4cd995'; ctx.font = '800 18px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${preview.hitChance}% HIT`, panelX + 72, card2Y + 56);

    fillRoundRect(ctx, panelX + 134, card2Y + 29, 124, 42, 6, '#141d29', preview.lethal ? '#ffd166' : '#66ccff', 1.4);
    ctx.fillStyle = preview.lethal ? '#ffd166' : '#ffffff'; ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText(preview.target ? `${preview.totalDamage} DMG${preview.lethal ? ' ★' : ''}` : 'AREA HIT', panelX + 196, card2Y + 56);

    fillRoundRect(ctx, panelX + 266, card2Y + 29, 114, 42, 6, '#141d29', PALETTE.borderBright, 1.2);
    ctx.fillStyle = preview.lethal ? '#ffd166' : '#ff9e96'; ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText(preview.lethal ? 'LETHAL KO' : preview.comboLabels[0] ? 'COMBO READY' : `ARM -${preview.armorMitigated}`, panelX + 323, card2Y + 54);

    drawFactorPills(ctx, preview.factors, panelX + 18, card2Y + 86, panelX + panelW - 16);
    if (preview.comboLabels.length > 0) {
      ctx.fillStyle = '#ffb347'; ctx.font = 'bold 10.5px system-ui, sans-serif';
      ctx.fillText(`EFFECT: ${preview.comboLabels.join(' · ')}`, panelX + 18, card2Y + 126);
    }
  } else if (showMissBreakdown) {
    const mb = last.missBreakdown;
    ctx.fillStyle = '#ff8b83'; ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`MISS BREAKDOWN: ${mb.attackerName.toUpperCase()} → ${mb.targetName.toUpperCase()}`, panelX + 18, card2Y + 20);

    const barX = panelX + 18; const barY = card2Y + 32; const barW = panelW - 36;
    fillRoundRect(ctx, barX, barY, barW, 24, 5, '#131b26', '#4a2b30', 1.2);
    fillRoundRect(ctx, barX + 1, barY + 1, Math.max(8, Math.round((barW * mb.hitChance) / 100)), 22, 4, 'rgba(76, 217, 149, 0.35)');
    const rollX = barX + Math.min(barW - 3, Math.round((barW * mb.roll) / 100));
    ctx.fillStyle = '#ff645a'; ctx.fillRect(rollX - 2, barY - 2, 4, 28);

    ctx.fillStyle = '#7cf2b7'; ctx.font = 'bold 10.5px system-ui, sans-serif';
    ctx.fillText(`HIT <= ${mb.hitChance}%`, barX + 8, barY + 16);
    ctx.fillStyle = '#ff9d96'; ctx.textAlign = 'right';
    ctx.fillText(`ROLLED ${mb.roll} (MISS)`, barX + barW - 8, barY + 16);

    drawFactorPills(ctx, mb.factors, panelX + 18, card2Y + 76, panelX + panelW - 16);
    ctx.fillStyle = '#ffd97d'; ctx.font = 'bold 10.5px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('CLIMB TO ELEV 2 (+15%) OR FLANK TO BYPASS COVER', panelX + 18, card2Y + 124);
  } else {
    const hoverTile = state.hoveredTile ? getTile(state.map, state.hoveredTile.x, state.hoveredTile.y) : null;
    const rule = hoverTile ? TERRAIN_RULES[hoverTile.terrain] : null;
    ctx.fillStyle = '#8be0ff'; ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(hoverTile ? `TILE ${tileCoordLabel(hoverTile.x, hoverTile.y)} · ${rule.label.toUpperCase()} (ELEV ${hoverTile.elevation})` : 'TACTICAL RULES & PREVIEW', panelX + 18, card2Y + 22);
    ctx.fillStyle = PALETTE.textSub; ctx.font = '600 11px system-ui, sans-serif';
    [
      '• High Ground (▲2): +15% Hit, +2 Ranged DMG, +1 Range.',
      '• Cover: Low Parapet -20%, Bastion Wall -35% (Flank bypasses).',
      '• Shove: Wall/Unit Slam +3 & Stun; Cliff Drop +3 into Oil.',
      '• Chains: Fire ignites connected Oil; Arc Lash chains Water.',
    ].forEach((t, idx) => ctx.fillText(t, panelX + 18, card2Y + 46 + idx * 21));
  }

  const card3Y = card2Y + card2H + 10;
  ctx.fillStyle = '#ff9e96'; ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('ASHBOUND ENEMY FORCE & TELEGRAPHED INTENTS', panelX + 16, card3Y + 14);

  const enemies = state.units.filter((u) => u.faction === 'enemy');
  let ry = card3Y + 22;
  for (const e of enemies) {
    const rowH = 50;
    const tile = getTile(state.map, e.x, e.y);
    const isHovered = state.hoveredTile && e.alive && state.hoveredTile.x === e.x && state.hoveredTile.y === e.y;
    fillRoundRect(ctx, panelX + 10, ry, panelW - 20, rowH, 6, !e.alive ? '#141a24' : isHovered ? '#33222b' : PALETTE.bgCard, !e.alive ? '#263040' : isHovered ? '#ffd166' : '#5e2c2d', isHovered ? 1.8 : 1.2);
    ctx.fillStyle = e.alive ? '#ffffff' : '#6c7a8e'; ctx.font = 'bold 11.5px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`${e.name.toUpperCase()} (${e.role})`, panelX + 18, ry + 17);
    ctx.textAlign = 'right'; ctx.fillStyle = e.alive ? '#ff9e96' : '#6c7a8e'; ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText(e.alive ? `HP ${e.hp}/${e.maxHp} · ARM ${e.armor} · E${tile?.elevation ?? 1}` : 'DEFEATED', panelX + panelW - 18, ry + 17);
    ctx.fillStyle = '#242f40'; ctx.fillRect(panelX + 18, ry + 23, panelW - 36, 5);
    if (e.alive) { ctx.fillStyle = '#e04f47'; ctx.fillRect(panelX + 18, ry + 23, Math.round(((panelW - 36) * e.hp) / e.maxHp), 5); }
    ctx.textAlign = 'left'; ctx.fillStyle = e.alive ? '#ffd166' : '#586578'; ctx.font = '600 10.5px system-ui, sans-serif';
    const stTag = e.statuses.stunned ? '[STUNNED] ' : e.statuses.burning > 0 ? '[BURNING] ' : '';
    ctx.fillText(e.alive ? `INTENT: ${stTag}${e.intent ? e.intent.label : 'Holding position'}` : 'Eliminated from the courtyard.', panelX + 18, ry + 42);
    ry += rowH + 6;
  }

  const squadY = ry + 4;
  ctx.fillStyle = '#8be0ff'; ctx.font = '800 10.5px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('LANTERN GUARD SQUAD', panelX + 16, squadY + 11);

  const players = state.units.filter((u) => u.faction === 'player');
  const sw = 90;
  players.forEach((p, idx) => {
    const sx = panelX + 10 + idx * (sw + 6);
    const sy = squadY + 18;
    const isAct = activeUnit && p.id === activeUnit.id;
    fillRoundRect(ctx, sx, sy, sw, 52, 6, isAct ? '#1f4463' : PALETTE.bgCard, isAct ? '#ffd166' : p.alive ? '#2d7fb3' : '#323c4c', isAct ? 1.8 : 1.1);
    ctx.fillStyle = p.alive ? '#ffffff' : '#6b788c'; ctx.font = 'bold 10.5px system-ui, sans-serif';
    ctx.fillText(p.name.toUpperCase(), sx + 7, sy + 16);
    ctx.fillStyle = p.alive ? '#8be0ff' : '#6b788c'; ctx.font = '600 9.5px system-ui, sans-serif';
    ctx.fillText(p.alive ? `HP ${p.hp}/${p.maxHp}` : 'FALLEN', sx + 7, sy + 30);
    ctx.fillStyle = '#ffd166';
    ctx.fillText(p.alive ? `AP ${p.ap}/${p.maxAp} · ${p.shortTag}` : '—', sx + 7, sy + 44);
  });
}

function drawOutcomeOverlay(ctx, state, hitboxes) {
  if (!state.outcome) return;
  const isWin = state.outcome.status === 'victory';

  if (!isWin) {
    ctx.fillStyle = 'rgba(9, 14, 21, 0.48)';
    ctx.fillRect(0, LAYOUT.topBarH, CANVAS_WIDTH, CANVAS_HEIGHT - LAYOUT.topBarH);
  }

  // Fit strictly within rows 2-5 and cols B-H so both lit beacons, all 4 victors,
  // all 5 greyed-out defeated raiders, and the right-hand roster remain 100% unclipped.
  const pw = 564;
  const ph = 296;
  const px = 110;
  const py = 232;
  const accent = isWin ? '#f5c747' : '#ff645a';

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 24;
  fillRoundRect(ctx, px, py, pw, ph, 12, 'rgba(15, 22, 34, 0.94)', accent, 3.2);
  ctx.restore();

  fillRoundRect(ctx, px + 12, py + 10, pw - 24, 56, 8, isWin ? '#dfa632' : '#cf4740', '#fff4cc', 1.6);
  ctx.fillStyle = '#0e141d'; ctx.font = '900 26px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(isWin ? `VICTORY · ${state.outcome.title}` : state.outcome.title, px + pw / 2, py + 39);
  ctx.fillStyle = '#1b1407'; ctx.font = '800 11.5px system-ui, sans-serif';
  ctx.fillText(state.outcome.reason, px + pw / 2, py + 58);

  const playersAlive = state.units.filter((u) => u.faction === 'player' && u.alive).length;
  const accuracy = state.stats.shotsFired > 0 ? Math.round((state.stats.shotsHit / state.stats.shotsFired) * 100) : 100;
  const metrics = [
    { label: 'TURNS TAKEN', value: `${state.outcome.turn} / ${state.maxTurns}`, color: '#f2c14e' },
    { label: 'FOES DEFEATED', value: `${state.stats.enemiesDefeated} / 5`, color: '#ff9e96' },
    { label: 'SQUAD SURVIVED', value: `${playersAlive} / 4`, color: '#8be0ff' },
    { label: 'DAMAGE DEALT', value: `${state.stats.totalDamage}`, color: '#ffffff' },
    { label: 'COMBOS & SHOVES', value: `${state.stats.combosTriggered} (${state.stats.shoveCollisions} Slams)`, color: '#ffb347' },
    { label: 'SHOT ACCURACY', value: `${accuracy}% (${state.stats.shotsHit}/${state.stats.shotsFired})`, color: '#4cd995' },
  ];

  const mw = 174; const mh = 44;
  metrics.forEach((m, idx) => {
    const mx = px + 14 + (idx % 3) * (mw + 7);
    const my = py + 74 + Math.floor(idx / 3) * (mh + 7);
    fillRoundRect(ctx, mx, my, mw, mh, 6, PALETTE.bgCard, PALETTE.borderBright, 1.2);
    ctx.fillStyle = PALETTE.textDim; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(m.label, mx + mw / 2, my + 14);
    ctx.fillStyle = m.color; ctx.font = '800 15.5px system-ui, sans-serif';
    ctx.fillText(m.value, mx + mw / 2, my + 34);
  });

  const squad = state.units.filter((u) => u.faction === 'player');
  const mvp = [...squad].sort((a, b) => b.damageDealt - a.damageDealt)[0];
  const sw = 129;
  squad.forEach((u, idx) => {
    const sx = px + 14 + idx * (sw + 7);
    const sy = py + 178;
    const isMvp = mvp && mvp.id === u.id;
    fillRoundRect(ctx, sx, sy, sw, 54, 6, PALETTE.bgCard, isMvp ? '#f2c14e' : PALETTE.borderMuted, isMvp ? 1.8 : 1.1);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 10.5px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`${u.name.toUpperCase()}${isMvp ? ' ★ MVP' : ''}`, sx + 7, sy + 16);
    ctx.fillStyle = '#8be0ff'; ctx.font = '600 9.5px system-ui, sans-serif';
    ctx.fillText(u.alive ? `HP ${u.hp}/${u.maxHp} · ${u.role}` : 'FALLEN', sx + 7, sy + 32);
    ctx.fillStyle = '#ffd166'; ctx.fillText(`${u.damageDealt} DMG · ${u.kills} KO`, sx + 7, sy + 46);
  });

  const btn = { x: px + pw / 2 - 134, y: py + 244, w: 268, h: 38 };
  fillRoundRect(ctx, btn.x, btn.y, btn.w, btn.h, 8, isWin ? '#dfa632' : '#cf4740', '#fff4cc', 2);
  ctx.fillStyle = '#0e141d'; ctx.font = '900 14.5px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('PLAY AGAIN  [R / ENTER]', btn.x + btn.w / 2, btn.y + 24);
  hitboxes.push({ ...btn, action: () => hitboxes.onRestart() });
}

export function renderBattle(ctx, state, uiCallbacks, nowSec = 0) {
  const hitboxes = [];
  hitboxes.onSelectAbility = uiCallbacks.onSelectAbility;
  hitboxes.onEndTurn = uiCallbacks.onEndTurn;
  hitboxes.onWaitTurn = uiCallbacks.onWaitTurn;
  hitboxes.onRestart = uiCallbacks.onRestart;
  hitboxes.onToggleMute = uiCallbacks.onToggleMute;

  ctx.fillStyle = PALETTE.bgDeep;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const activeUnit = getActiveUnit(state);
  const reach = activeUnit && activeUnit.faction === 'player' && activeUnit.ap > 0 ? computeMoveReach(state, activeUnit) : { tiles: new Map() };
  const activeAbility = activeUnit ? activeUnit.abilities[state.selectedAbilityIndex] || activeUnit.abilities[0] : null;
  const targets = activeUnit && activeUnit.faction === 'player' && activeAbility ? computeAbilityTargets(state, activeUnit, activeAbility) : new Map();

  let preview = null;
  if (activeUnit && activeUnit.faction === 'player' && activeAbility && state.hoveredTile) {
    const p = previewAction(state, activeUnit, activeAbility, state.hoveredTile.x, state.hoveredTile.y);
    if (p.valid) preview = p;
  }

  fillRoundRect(ctx, LAYOUT.boardX - 18, LAYOUT.boardY - 21, LAYOUT.dockW + 24, 631, 10, '#131b26', PALETTE.borderMuted, 1.5);
  drawBoardRuler(ctx);

  const victoryLit = state.outcome?.status === 'victory';
  for (let y = 0; y < state.map.rows; y++) {
    for (let x = 0; x < state.map.cols; x++) {
      drawTerrainTile(ctx, state.map, state.map.tiles[y][x], nowSec, victoryLit);
    }
  }

  drawVictoryBeacons(ctx, state);
  drawBoardOverlays(ctx, state, activeUnit, reach, targets, preview);

  if (state.hoveredTile && !state.outcome) {
    const ht = getTile(state.map, state.hoveredTile.x, state.hoveredTile.y);
    if (ht) {
      const hr = tileScreenRect(ht.x, ht.y, ht.elevation);
      drawCornerBrackets(ctx, hr.x + 2, hr.y + 2, hr.w - 4, hr.h - 4, 14, '#ffffff', 2.6);
    }
  }

  for (const unit of state.units) {
    if (!unit.alive) {
      const t = getTile(state.map, unit.x, unit.y);
      if (t) drawFallenMarker(ctx, unit, t);
    }
  }

  const livingSorted = state.units.filter((u) => u.alive).sort((a, b) => a.y - b.y);
  for (const unit of livingSorted) {
    const tile = getTile(state.map, unit.x, unit.y);
    if (tile) drawUnitSilhouette(ctx, state, unit, tile, activeUnit && unit.id === activeUnit.id);
  }

  drawMissSpotlightPass(ctx, state, activeUnit, nowSec);
  drawEffectsAndPreview(ctx, state, activeUnit, preview);
  drawTopRibbon(ctx, state, activeUnit, hitboxes, uiCallbacks.isMuted());
  drawBottomDock(ctx, state, activeUnit, hitboxes);
  drawRightPanel(ctx, state, activeUnit, preview);
  drawBoardLegend(ctx);
  drawOutcomeOverlay(ctx, state, hitboxes);

  return hitboxes;
}
