// Rebuilds fighters/roster.json from the .glb files in fighters/.
// Run: node tools/build-roster.mjs   (the GitHub Action runs it for you when a .glb is pushed)
// Optional per-fighter settings go in fighters/<id>.json, e.g. { "name": "ShockBot", "faction": "Brobots", "signature": "shock-uppercut", "height": 1.85, "rotateY": 180 }
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fighters');
const title = (id) => id.split(/[-_ ]+/).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const fighters = [{ id: 'sparring-bot', name: 'Sparring Bot', faction: 'Brobots', signature: 'haymaker' }];
for (const f of readdirSync(dir).filter((f) => /\.glb$/i.test(f)).sort()) {
  const id = f.replace(/\.glb$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const extra = join(dir, f.replace(/\.glb$/i, '.json'));
  let o = {};
  if (existsSync(extra)) { try { o = JSON.parse(readFileSync(extra, 'utf8')); } catch (e) { console.error(`skip bad ${extra}: ${e.message}`); } }
  fighters.push({ id, name: title(id), faction: 'Brobots', ...o, file: f });
}
const out = JSON.stringify({ fighters }, null, 2) + '\n';
const path = join(dir, 'roster.json');
if (!existsSync(path) || readFileSync(path, 'utf8') !== out) { writeFileSync(path, out); console.log(`roster.json: ${fighters.length} fighters`); }
else console.log('roster.json already up to date');
