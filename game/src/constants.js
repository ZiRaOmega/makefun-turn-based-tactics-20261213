// Core configuration, layout geometry, terrain rules, class blueprints, and palette tokens.

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 800;
export const GRID_COLS = 10;
export const GRID_ROWS = 8;
export const MAX_TURNS = 12;

export const LAYOUT = {
  topBarH: 62,
  boardX: 24,
  boardY: 85,
  tileW: 82,
  tileH: 76,
  dockX: 24,
  dockY: 698,
  dockW: 820,
  dockH: 74,
  panelX: 862,
  panelY: 64,
  panelW: 398,
  panelH: 708,
  legendX: 6,
  legendY: 775,
  legendW: 1254,
  legendH: 24,
};

export const PALETTE = {
  bgDeep: '#0f151e',
  bgPanel: '#161e2b',
  bgCard: '#1d2738',
  bgCardAlt: '#233044',
  borderMuted: '#324258',
  borderBright: '#587194',
  textMain: '#f1ece1',
  textSub: '#b8c3d4',
  textDim: '#7f8fa6',
  elev0: '#495a69',
  elev0Side: '#2c3844',
  elev1: '#c6b79b',
  elev1Alt: '#bca98b',
  elev1Side: '#7f715c',
  elev2: '#dfd2b8',
  elev2Alt: '#d4c5a8',
  elev2Side: '#938368',
  waterTop: '#2a6f8f',
  waterHi: '#4da2c4',
  oilTop: '#242329',
  oilSheen: '#52496b',
  fireCore: '#ff942e',
  fireGlow: '#ff5226',
  brazierStone: '#5a4d46',
  parapetTop: '#8e887e',
  parapetFace: '#5a554e',
  bridgeWood: '#9a7149',
  bridgePlank: '#6f4f31',
  beaconGold: '#f2c14e',
  playerMain: '#2d9cdb',
  playerDark: '#164d73',
  playerLight: '#8be0ff',
  enemyMain: '#e04f47',
  enemyDark: '#6e1f1c',
  enemyLight: '#ff9e96',
  overwatchEdge: '#ffd166',
  goodGreen: '#4cd995',
  missRed: '#ff645a',
};

export const TERRAIN_RULES = {
  stone: { label: 'Flagstone', moveCost: 1, cover: 0, passable: true },
  bridge: { label: 'Sluice Bridge', moveCost: 1, cover: 0, passable: true },
  water: { label: 'Sluice Canal', moveCost: 2, cover: 0, passable: true, conductsShock: true },
  oil: { label: 'Pitch Oil', moveCost: 2, cover: 0, passable: true, flammable: true },
  fire: { label: 'Blazing Oil', moveCost: 2, cover: 0, passable: true, burnDamage: 3 },
  brazier: { label: 'Cinder Brazier', moveCost: 99, cover: 20, passable: false, hazardDamage: 3 },
  halfwall: { label: 'Low Parapet', moveCost: 99, cover: 20, passable: false },
  pillar: { label: 'Bastion Wall', moveCost: 99, cover: 35, passable: false },
  beacon: { label: 'Vantage Sigil', moveCost: 1, cover: 0, passable: true, accuracyBonus: 10 },
};

export const TACTICAL_MODIFIERS = {
  highGroundHit: 15,
  highGroundDamage: 2,
  highGroundRange: 1,
  lowGroundHit: -15,
  halfCoverPenalty: -20,
  fullCoverPenalty: -35,
  flankHitBonus: 20,
  flankDamageBonus: 3,
  wallSlamDamage: 3,
  cliffDropDamage: 3,
  brazierDunkDamage: 3,
  oilChainDamage: 4,
  waterShockDamage: 3,
  minHitChance: 10,
  maxHitChance: 98,
};

export const UNIT_CLASSES = {
  halberdier: {
    role: 'Halberdier', shortTag: 'VNG', maxHp: 16, armor: 2, move: 4, speed: 6,
    abilities: [
      { id: 'pike_thrust', name: 'Pike Thrust', hotkey: '1', apCost: 1, minRange: 1, maxRange: 2, baseDamage: 6, baseHit: 85, pierce: 1, targetType: 'enemy', desc: 'Reach polearm strike; pierces 1 armor.' },
      { id: 'shield_shove', name: 'Shield Shove', hotkey: '2', apCost: 1, minRange: 1, maxRange: 1, baseDamage: 4, baseHit: 95, pierce: 0, shoveDist: 2, targetType: 'enemy', desc: 'Knock foe 2 tiles: wall slam (+3+stun), cliff drop (+3), or hazard dunk.' },
      { id: 'bulwark_guard', name: 'Bulwark', hotkey: '3', apCost: 1, minRange: 0, maxRange: 0, baseDamage: 0, baseHit: 100, targetType: 'self', guardArmor: 2, desc: '+2 armor until next turn.' },
    ],
  },
  arbalest: {
    role: 'Arbalest', shortTag: 'MRK', maxHp: 11, armor: 0, move: 4, speed: 8,
    abilities: [
      { id: 'bolt_volley', name: 'Bolt Volley', hotkey: '1', apCost: 1, minRange: 2, maxRange: 5, baseDamage: 6, baseHit: 80, pierce: 1, ranged: true, targetType: 'enemy', desc: 'Precision bolt; gains +1 range & +2 DMG on High Ground.' },
      { id: 'overwatch_pin', name: 'Overwatch', hotkey: '2', apCost: 1, minRange: 1, maxRange: 4, baseDamage: 5, baseHit: 80, pierce: 1, ranged: true, targetType: 'tile_zone', zoneRadius: 1, desc: 'Watch a 3x3 zone; fires automatically if an enemy enters.' },
      { id: 'focus_step', name: 'Focus Aim', hotkey: '3', apCost: 1, minRange: 0, maxRange: 0, baseDamage: 0, baseHit: 100, targetType: 'self', focusBonus: 20, desc: 'Gain +20% Hit & +2 DMG on your next shot.' },
    ],
  },
  pyromancer: {
    role: 'Pyromancer', shortTag: 'PYR', maxHp: 10, armor: 0, move: 4, speed: 7,
    abilities: [
      { id: 'cinder_flask', name: 'Cinder Flask', hotkey: '1', apCost: 1, minRange: 1, maxRange: 4, baseDamage: 5, baseHit: 90, pierce: 2, ranged: true, ignitesOil: true, splashCross: true, targetType: 'any_tile', desc: 'Splash fire in + shape; ignites connected Oil Pools.' },
      { id: 'arc_lash', name: 'Arc Lash', hotkey: '2', apCost: 1, minRange: 1, maxRange: 4, baseDamage: 5, baseHit: 90, pierce: 2, ranged: true, shocksWater: true, targetType: 'enemy', desc: 'Lightning bolt chaining through connected Sluice Water.' },
      { id: 'oil_pitch', name: 'Oil Pitch', hotkey: '3', apCost: 1, minRange: 1, maxRange: 3, baseDamage: 2, baseHit: 100, ranged: true, coatsOil: true, targetType: 'any_tile', desc: 'Coats target tile in flammable Pitch Oil.' },
    ],
  },
  banneret: {
    role: 'Banneret', shortTag: 'TAC', maxHp: 13, armor: 1, move: 5, speed: 9,
    abilities: [
      { id: 'flank_sabre', name: 'Flank Sabre', hotkey: '1', apCost: 1, minRange: 1, maxRange: 1, baseDamage: 5, baseHit: 90, pierce: 0, extraFlankDamage: 2, targetType: 'enemy', desc: 'Agile slash; deals bonus damage when Flanking.' },
      { id: 'rally_horn', name: 'Rally Horn', hotkey: '2', apCost: 1, minRange: 1, maxRange: 3, healAmount: 4, grantAp: 1, baseHit: 100, targetType: 'ally', desc: 'Heal ally +4 HP, cure Burning/Stun, and grant +1 AP.' },
      { id: 'gale_push', name: 'Banner Push', hotkey: '3', apCost: 1, minRange: 1, maxRange: 2, baseDamage: 3, baseHit: 92, shoveDist: 1, targetType: 'enemy', desc: 'Sweeps foe back 1 tile to break cover.' },
    ],
  },
  ironclad: {
    role: 'Ironclad', shortTag: 'HVY', maxHp: 15, armor: 2, move: 3, speed: 4,
    abilities: [
      { id: 'maul_slam', name: 'Maul Slam', hotkey: '1', apCost: 1, minRange: 1, maxRange: 1, baseDamage: 6, baseHit: 82, pierce: 1, shoveDist: 1, targetType: 'enemy', desc: 'Heavy iron strike pushing targets back 1 tile.' },
    ],
  },
  slinger: {
    role: 'Slinger', shortTag: 'BOW', maxHp: 10, armor: 0, move: 4, speed: 7,
    abilities: [
      { id: 'barbed_shot', name: 'Barbed Shot', hotkey: '1', apCost: 1, minRange: 2, maxRange: 5, baseDamage: 5, baseHit: 78, pierce: 1, ranged: true, targetType: 'enemy', desc: 'Long-range crossbow volley exploiting elevation.' },
    ],
  },
  sapper: {
    role: 'Sapper', shortTag: 'SAP', maxHp: 11, armor: 0, move: 4, speed: 6,
    abilities: [
      { id: 'ember_pot', name: 'Ember Pot', hotkey: '1', apCost: 1, minRange: 1, maxRange: 3, baseDamage: 4, baseHit: 85, pierce: 1, ranged: true, ignitesOil: true, targetType: 'enemy', desc: 'Throws hot embers igniting nearby oil.' },
    ],
  },
  lancer: {
    role: 'Lancer', shortTag: 'LNC', maxHp: 12, armor: 1, move: 5, speed: 8,
    abilities: [
      { id: 'skewer_lunge', name: 'Skewer Lunge', hotkey: '1', apCost: 1, minRange: 1, maxRange: 2, baseDamage: 5, baseHit: 84, pierce: 1, targetType: 'enemy', desc: 'Fast flank spear lunge.' },
    ],
  },
  captain: {
    role: 'Ash-Captain', shortTag: 'CPT', maxHp: 18, armor: 2, move: 4, speed: 5,
    abilities: [
      { id: 'cinder_cleave', name: 'Cinder Cleave', hotkey: '1', apCost: 1, minRange: 1, maxRange: 1, baseDamage: 7, baseHit: 85, pierce: 1, shoveDist: 1, targetType: 'enemy', desc: 'Commanding twin-axe cleave that shoves back 1 tile.' },
    ],
  },
};
