# Duet Fighting

v3 of the BroBots vs Humans vs Aliens fighting game. First person, built from scratch for phones.

Open `index.html` from any static host (GitHub Pages, Vercel, Netlify). No build step: plain ES modules and a vendored copy of three.js.

## How to play (touch)

Four light beams run down the screen, and each one is a slider. Slide up and let go: a short, medium or long slide throws a different strike.

- **Inner two beams are your hands:** short = jab to the head (a tap works too), medium = cross to the body, long = hook to the head.
- **Outer two beams are your legs:** short = low kick, medium = body kick, long = head kick.
- **Swipe down on any beam** for your fighter's signature move. Each fighter has its own (set in `fighters/<id>.json`).
- **Guard:** hold a hand beam still. Your thumb's height sets the guard level (top head, middle body, bottom legs), and a guard only blocks that level.
- **Move:** hold a leg beam still, then drag up to step in or down to back off. Flick sideways on any beam to slip.

The opponent's attack glows red (head), gold (body) or blue (legs) before it lands, and the matching beam flashes.

Keyboard: 1/2/3 level, J/K jab/cross, H/L hook, G signature, U/I kick, Space guard, W/S step, A/D slip, X duck.

## Adding fighters

Push a rigged `.glb` into `fighters/`. See [fighters/README.md](fighters/README.md).

## Link options

- `?fighter=shockbot` pick an opponent
- `?diff=easy|normal|hard`
- `?demo=1` watch two CPUs fight
- `?debug=1` frame rate and state readout
- `?sig=axe-kick` try another signature move as yourself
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
