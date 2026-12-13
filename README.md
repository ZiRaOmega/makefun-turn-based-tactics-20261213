# Cindercrest Tactics — Elevated Siege Grid & Chain-Combo Tactics

[![Bounty](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![Rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ZiRaOmega/makefun-turn-based-tactics-20261213/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![Reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ZiRaOmega/makefun-turn-based-tactics-20261213/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

An original turn-based grid tactics game built with plain offline ES modules and a procedural 2.5D canvas renderer. Command the four wardens of the **Lantern Guard** against the telegraphed **Ashbound Compact** raiders on the terraced **Sluicegate Bastion** battlefield within a 12-turn siege clock.

Built for the [make.fun Best Turn-Based Tactics Game bounty](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600).

## Tactical Systems

- **Initiative Turn Order & 2 AP Economy**: Act in speed order shown along the top ribbon; delay turns with `Q` to spring traps.
- **3-Tier Elevation & Sightline Cover**: High Ground (`▲2`) grants `+15%` Hit, `+2` Ranged DMG, and `+1` Range; uphill fire suffers `-15%` Hit, Low Parapets grant `-20%` Cover, and Bastion Walls grant `-35%` Full Cover. Every missed shot explains its exact modifiers on the board and in the breakdown panel.
- **Directional Shove Physics**: Knock enemies into walls or units for `+3` collision damage and Stun, off ledges for `+3` Cliff Drop, or into Cinder Braziers and Pitch Oil.
- **Elemental Surface Chains**: Fire abilities ignite every connected Pitch Oil tile at once (`OIL CHAIN IGNITE`), while Arc Lash chains lightning across flooded Sluice Canal water.
- **Flanking & Overwatch Zones**: Pincer targets opposite an ally for `+20%` Hit, `+3` DMG, and cover bypass; arm Overwatch zones to intercept moving enemies.
- **Telegraphed Enemy Intents**: Every enemy's next target, move, and expected damage is drawn on the board and listed in plain words in the right-hand roster.

## Controls

| Input | Action |
| --- | --- |
| **Mouse Click** | Move onto a highlighted blue tile, strike a highlighted target, or click HUD buttons |
| **Mouse Hover** | Preview exact hit chance, cover/elevation modifiers, damage, shove path, and elemental chains |
| **`1` / `2` / `3`** | Select active unit ability |
| **`Arrow Keys` / `WASD`** | Move board cursor |
| **`Tab`** | Cycle valid targets in range |
| **`Enter`** | Confirm action on cursor tile (or Play Again on end screen) |
| **`Space` / `E`** | End active unit's turn |
| **`Q`** | Wait / delay unit to end of current round |
| **`M`** | Toggle procedural WebAudio sound effects |
| **`R`** | Restart battle |

## Running Locally

```bash
node serve.ts --port 8080
# Open http://127.0.0.1:8080 in desktop Chrome
```

To verify the headless playtest and build the dossier locally:

```bash
node tools/playtest.mjs
MAKEFUN_OUTPUT_DIR=out node main.ts
```
