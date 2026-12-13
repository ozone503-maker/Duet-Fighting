# Fighters

Drop a rigged, textured `.glb` in this folder and push. That's it.

- The file name becomes the fighter: `shockbot.glb` shows up as **ShockBot** (its name comes from `shockbot.json`).
- A GitHub Action rebuilds `roster.json` when anything in this folder changes. To do it by hand: `node tools/build-roster.mjs`.
- Open a fighter straight away with `?fighter=shockbot` on the game link, even before the roster updates.
- The first fighter with a `.glb` becomes the default opponent. The Sparring Bot (built in code) stays as a fallback.

Works with Meshy and Mixamo rigs (and most Blender humanoid rigs). The game finds the hips, spine, head, arms and legs by bone name, sizes the fighter to about 1.85 m, puts its feet on the floor and turns it to face you.

Optional `<id>.json` settings:

| key | what it does |
| --- | --- |
| `name` | name on the title screen and health bar |
| `faction` | Brobots, Humans or Aliens |
| `signature` | the swipe-down move: `uppercut`, `haymaker`, `shock-uppercut`, `body-blow`, `axe-kick` or `leg-sweep` (new ones go in `js/moves.js`) |
| `height` | height in metres (default 1.85) |
| `rotateY` | extra turn in degrees if the model faces the wrong way |

Keep each file under about 15 MB so it loads fast on a phone (Meshy's "medium" texture size is plenty).
