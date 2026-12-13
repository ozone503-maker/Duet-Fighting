# Duet Fighting

v3 of the BroBots vs Humans vs Aliens fighting game. First person, built from scratch for phones.

Open `index.html` from any static host (GitHub Pages, Vercel, Netlify). No build step: plain ES modules and a vendored copy of three.js.

## How to play (touch)

Four light beams run down the screen.

- **Inner two beams are your hands.** Tap to jab (left) or cross (right). Swipe up for an uppercut, swipe outward for a hook. Hold to guard.
- **Outer two beams are your legs.** Tap to kick. Hold and drag up or down to step in or back. Flick sideways to slip, flick down to duck, flick up to dash in.
- **How high your thumb is picks the level:** top third = head, middle = body, bottom = legs. A guard only blocks the level it's at. The opponent's attack glows red (head), gold (body) or blue (legs) before it lands, and the matching beam flashes.

Keyboard: 1/2/3 level, J/K jab/cross, H/L hook, N/M uppercut, U/I kick, Space guard, W/S step, A/D slip, X duck.

## Adding fighters

Push a rigged `.glb` into `fighters/`. See [fighters/README.md](fighters/README.md).

## Link options

- `?fighter=shockbot` pick an opponent
- `?diff=easy|normal|hard`
- `?demo=1` watch two CPUs fight
- `?debug=1` frame rate and state readout
- `?dpr=1.25` force render resolution

## Code

| file | what it does |
| --- | --- |
| `js/main.js` | game flow, rounds, input to moves |
| `js/combat.js` | 60 Hz fight sim: frame data, hit detection, blocking, damage |
| `js/moves.js` | move list, frame data and strike paths |
| `js/fighter.js` | loads a fighter and animates it (procedural, rig-agnostic) |
| `js/rig.js` | finds bones in any humanoid rig, two-bone IK |
| `js/player.js` | your first-person fists, legs and camera |
| `js/cpu.js` | the opponent's brain |
| `js/input.js` | the four beams |
| `js/stage.js` | arena, lighting, post effects |

## Credits

three.js (MIT, in `lib/three`). The Sparring Bot stand-in is built in code.
