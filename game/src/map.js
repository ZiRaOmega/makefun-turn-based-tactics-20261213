// Terraced battlefield map generator, coordinate utilities, and elemental surface flood-fill.

import { GRID_COLS, GRID_ROWS, TERRAIN_RULES } from './constants.js';

export const SCENARIOS = {
  sluicegate: {
    id: 'sluicegate',
    name: 'Sluicegate Bastion',
    subtitle: 'Clear the Ashbound raiders holding the terraced sluice courtyard',
    elevations: [
      [2, 2, 1, 1, 0, 0, 1, 1, 2, 2],
      [2, 2, 1, 1, 0, 0, 1, 1, 2, 2],
      [2, 1, 1, 1, 1, 1, 1, 1, 2, 2],
      [1, 1, 1, 1, 0, 0, 1, 1, 1, 2],
      [1, 1, 1, 1, 0, 0, 1, 1, 1, 2],
      [2, 1, 1, 1, 1, 1, 1, 1, 2, 2],
      [2, 2, 1, 1, 0, 0, 1, 1, 2, 2],
      [2, 2, 1, 1, 0, 0, 1, 1, 2, 2],
    ],
    // Legend: . stone, W water, B bridge, O oil, R brazier, H halfwall, P pillar, V beacon
    terrain: [
      '..H.WW..P.',
      '.V..WW.P..',
      '..H.BB.O..',
      'R...WW.OO.',
      '..PHWWOO..',
      '.O..BB..HR',
      '.OO.WW..V.',
      '....WW.H..',
    ],
    playerSpawns: [
      { id: 'bram', name: 'Bram', classKey: 'halberdier', x: 2, y: 3 },
      { id: 'vera', name: 'Vera', classKey: 'arbalest', x: 1, y: 1 },
      { id: 'soren', name: 'Soren', classKey: 'pyromancer', x: 2, y: 5 },
      { id: 'talia', name: 'Talia', classKey: 'banneret', x: 3, y: 2 },
    ],
    enemySpawns: [
      { id: 'garr', name: 'Garr', classKey: 'ironclad', x: 6, y: 2 },
      { id: 'kess', name: 'Kess', classKey: 'slinger', x: 8, y: 1 },
      { id: 'durn', name: 'Durn', classKey: 'sapper', x: 8, y: 4 },
      { id: 'vex', name: 'Vex', classKey: 'lancer', x: 6, y: 5 },
      { id: 'marek', name: 'Marek', classKey: 'captain', x: 8, y: 6 },
    ],
  },
  cinderbridge: {
    id: 'cinderbridge',
    name: 'Cinder Span',
    subtitle: 'Storm the twin oil-slick causeways and break the Ironclad line',
    elevations: [
      [2, 2, 2, 1, 0, 0, 1, 2, 2, 2],
      [2, 1, 1, 1, 0, 0, 1, 1, 1, 2],
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      [1, 1, 0, 0, 0, 0, 0, 0, 1, 1],
      [1, 1, 0, 0, 0, 0, 0, 0, 1, 1],
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      [2, 1, 1, 1, 0, 0, 1, 1, 1, 2],
      [2, 2, 2, 1, 0, 0, 1, 2, 2, 2],
    ],
    terrain: [
      '.V..WW..P.',
      '..H.WW.OO.',
      '.OO.BB.OO.',
      'R.WWWWWW.R',
      '..WWWWWW..',
      '..O.BB.OO.',
      '..H.WW..H.',
      '....WW..V.',
    ],
    playerSpawns: [
      { id: 'bram', name: 'Bram', classKey: 'halberdier', x: 3, y: 2 },
      { id: 'vera', name: 'Vera', classKey: 'arbalest', x: 1, y: 0 },
      { id: 'soren', name: 'Soren', classKey: 'pyromancer', x: 1, y: 5 },
      { id: 'talia', name: 'Talia', classKey: 'banneret', x: 3, y: 5 },
    ],
    enemySpawns: [
      { id: 'garr', name: 'Garr', classKey: 'ironclad', x: 6, y: 2 },
      { id: 'kess', name: 'Kess', classKey: 'slinger', x: 9, y: 0 },
      { id: 'durn', name: 'Durn', classKey: 'sapper', x: 8, y: 4 },
      { id: 'vex', name: 'Vex', classKey: 'lancer', x: 6, y: 5 },
      { id: 'marek', name: 'Marek', classKey: 'captain', x: 8, y: 7 },
    ],
  },
};

const CHAR_TO_TERRAIN = {
  '.': 'stone',
  W: 'water',
  B: 'bridge',
  O: 'oil',
  F: 'fire',
  R: 'brazier',
  H: 'halfwall',
  P: 'pillar',
  V: 'beacon',
};

export function inBounds(x, y) {
  return x >= 0 && x < GRID_COLS && y >= 0 && y < GRID_ROWS;
}

export function tileKey(x, y) {
  return `${x},${y}`;
}

export function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function tileCoordLabel(x, y) {
  return `${String.fromCharCode(65 + x)}${y + 1}`;
}

export function buildScenarioMap(scenarioId = 'sluicegate') {
  const spec = SCENARIOS[scenarioId] || SCENARIOS.sluicegate;
  const tiles = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    const row = [];
    for (let x = 0; x < GRID_COLS; x++) {
      const code = spec.terrain[y][x] || '.';
      const terrain = CHAR_TO_TERRAIN[code] || 'stone';
      const elevation = spec.elevations[y][x] ?? 1;
      row.push({
        x,
        y,
        elevation,
        terrain,
        burnTurns: terrain === 'fire' ? 3 : 0,
        scorchMarks: 0,
      });
    }
    tiles.push(row);
  }
  return {
    id: spec.id,
    name: spec.name,
    subtitle: spec.subtitle,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    tiles,
    playerSpawns: spec.playerSpawns,
    enemySpawns: spec.enemySpawns,
  };
}

export function getTile(map, x, y) {
  if (!inBounds(x, y)) return null;
  return map.tiles[y][x];
}

export function isPassableTile(map, x, y) {
  const tile = getTile(map, x, y);
  if (!tile) return false;
  return Boolean(TERRAIN_RULES[tile.terrain]?.passable);
}

export function findConnectedSurface(map, startX, startY, predicate) {
  const start = getTile(map, startX, startY);
  if (!start || !predicate(start)) return [];
  const visited = new Set([tileKey(startX, startY)]);
  const queue = [start];
  const result = [];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (queue.length > 0) {
    const cur = queue.shift();
    result.push(cur);
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const key = tileKey(nx, ny);
      if (visited.has(key)) continue;
      const next = getTile(map, nx, ny);
      if (next && predicate(next)) {
        visited.add(key);
        queue.push(next);
      }
    }
  }
  return result;
}
