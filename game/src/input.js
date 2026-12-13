// Unified mouse and keyboard controller for board navigation, abilities, turn passing, and HUD buttons.

import { CANVAS_HEIGHT, CANVAS_WIDTH, GRID_COLS, GRID_ROWS, LAYOUT } from './constants.js';
import { inBounds, tileKey } from './map.js';
import { computeAbilityTargets, computeMoveReach, getUnitAt } from './tactics.js';

export function screenToCanvas(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = CANVAS_WIDTH / rect.width;
  const scaleY = CANVAS_HEIGHT / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

export function canvasToTile(cx, cy) {
  const tx = Math.floor((cx - LAYOUT.boardX) / LAYOUT.tileW);
  const ty = Math.floor((cy - LAYOUT.boardY) / LAYOUT.tileH);
  if (!inBounds(tx, ty)) return null;
  return { x: tx, y: ty };
}

export function attachInputController(canvas, handlers) {
  const onPointerMove = (ev) => {
    const pos = screenToCanvas(canvas, ev.clientX, ev.clientY);
    const tile = canvasToTile(pos.x, pos.y);
    handlers.onHover(tile, pos);
  };

  const onPointerDown = (ev) => {
    if (ev.button !== 0) return;
    canvas.focus();
    handlers.onFirstGesture();
    const pos = screenToCanvas(canvas, ev.clientX, ev.clientY);

    // Check UI button hitboxes registered by the renderer.
    const hitboxes = handlers.getHitboxes();
    for (const box of hitboxes) {
      if (pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h) {
        box.action();
        return;
      }
    }

    const tile = canvasToTile(pos.x, pos.y);
    if (tile) {
      handlers.onTileClick(tile.x, tile.y);
    }
  };

  const onKeyDown = (ev) => {
    handlers.onFirstGesture();
    const key = ev.key;
    const state = handlers.getState();

    if (key === 'r' || key === 'R') {
      ev.preventDefault();
      handlers.onRestart();
      return;
    }
    if (key === 'm' || key === 'M') {
      ev.preventDefault();
      handlers.onToggleMute();
      return;
    }
    if (state.outcome) {
      if (key === 'Enter' || key === ' ') {
        ev.preventDefault();
        handlers.onRestart();
      }
      return;
    }

    if (key === '1' || key === '2' || key === '3') {
      ev.preventDefault();
      handlers.onSelectAbility(Number(key) - 1);
      return;
    }
    if (key === ' ' || key === 'e' || key === 'E') {
      ev.preventDefault();
      handlers.onEndTurn();
      return;
    }
    if (key === 'w' || key === 'W') {
      // Shift+W or bare W delays turn when not moving cursor with WASD?
      // Use Q to Wait/Delay so WASD cleanly moves the tactical cursor!
      ev.preventDefault();
      handlers.onMoveCursor(0, -1);
      return;
    }
    if (key === 'q' || key === 'Q') {
      ev.preventDefault();
      handlers.onWaitTurn();
      return;
    }
    if (key === 'ArrowUp') {
      ev.preventDefault();
      handlers.onMoveCursor(0, -1);
      return;
    }
    if (key === 'ArrowDown' || key === 's' || key === 'S') {
      ev.preventDefault();
      handlers.onMoveCursor(0, 1);
      return;
    }
    if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
      ev.preventDefault();
      handlers.onMoveCursor(-1, 0);
      return;
    }
    if (key === 'ArrowRight' || key === 'd' || key === 'D') {
      ev.preventDefault();
      handlers.onMoveCursor(1, 0);
      return;
    }
    if (key === 'Enter') {
      ev.preventDefault();
      if (state.cursorTile) handlers.onTileClick(state.cursorTile.x, state.cursorTile.y);
      return;
    }
    if (key === 'Tab') {
      ev.preventDefault();
      handlers.onCycleTarget();
      return;
    }
  };

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);

  return () => {
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
  };
}

export function resolveSmartTileAction(state, activeUnit, tx, ty) {
  if (!activeUnit || activeUnit.faction !== 'player' || activeUnit.ap <= 0) {
    return { type: 'inspect', unit: getUnitAt(state, tx, ty) };
  }
  const ability = activeUnit.abilities[state.selectedAbilityIndex] || activeUnit.abilities[0];
  const targets = computeAbilityTargets(state, activeUnit, ability);
  const key = tileKey(tx, ty);
  const targetEntry = targets.get(key);

  if (targetEntry && targetEntry.valid) {
    // For any_tile abilities, clicking an empty walkable tile inside move reach moves unless it hits an enemy or oil!
    if (ability.targetType === 'any_tile') {
      const occ = getUnitAt(state, tx, ty);
      const tile = state.map.tiles[ty]?.[tx];
      const reach = computeMoveReach(state, activeUnit);
      if (!occ && tile?.terrain !== 'oil' && reach.tiles.has(key) && state.selectedAbilityIndex === 0) {
        return { type: 'move', x: tx, y: ty };
      }
    }
    return { type: 'ability', ability, x: tx, y: ty };
  }

  const reach = computeMoveReach(state, activeUnit);
  if (reach.tiles.has(key)) {
    return { type: 'move', x: tx, y: ty };
  }

  return { type: 'inspect', unit: getUnitAt(state, tx, ty) };
}

export function clampCursor(x, y) {
  return {
    x: Math.max(0, Math.min(GRID_COLS - 1, x)),
    y: Math.max(0, Math.min(GRID_ROWS - 1, y)),
  };
}
