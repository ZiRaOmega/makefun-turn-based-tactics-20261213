// Deterministic seeded PRNG (Mulberry32) so battles and staged screenshots reproduce cleanly.

export function createRng(seed = 7) {
  let state = (Number(seed) >>> 0) || 7;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    seed: state,
    next,
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    rollPercent() {
      return Math.floor(next() * 100) + 1;
    },
  };
}

export function rollHit(rng, hitChance, forcedRoll = null) {
  const roll = forcedRoll !== null ? forcedRoll : rng.rollPercent();
  return {
    roll,
    hit: roll <= hitChance,
  };
}
