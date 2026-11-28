// Meridian Radar — Pre-Token Protocol Implied Valuation & Farming Terminal entrypoint (v1).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMeridianRadar, parseSnapshotFile, serializeRadarScript, validateBoard } from './lib/valuation-engine.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const IMAGE_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function readFlag(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${flag}`);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${flag}=`));
  return eq ? eq.slice(flag.length + 3) : fallback;
}

function copyFlatDir(src: string, dst: string): string[] {
  if (!existsSync(src)) return [];
  mkdirSync(dst, { recursive: true });
  const names: string[] = [];
  for (const f of readdirSync(src).sort()) {
    if (f.startsWith('.')) continue;
    const p = join(src, f);
    if (statSync(p).isFile()) {
      copyFileSync(p, join(dst, f));
      names.push(f);
    }
  }
  return names;
}

const inputArg = readFlag('input', '/input');
const snapPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapPath)) {
  process.stderr.write(`meridian-radar: missing snapshot at ${snapPath}\n`);
  process.exit(2);
}
const outDir = readFlag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshotFile(readFileSync(snapPath, 'utf8'));
const { board, payload } = buildMeridianRadar(snapshot);
const err = validateBoard(board, snapshot);
if (err) {
  process.stderr.write(`meridian-radar: board validation failed: ${err}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), serializeRadarScript(payload));
copyFlatDir(join(root, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyFlatDir(join(root, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3 || shots.some((n) => !IMAGE_NAME_RE.test(n))) {
  process.stderr.write(`meridian-radar: invalid screenshots (${shots.length})\n`);
  process.exit(1);
}

const dossier = buildDossier(outDir, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
const dossierBytes = Buffer.byteLength(dossier, 'utf8');
if (dossierBytes > 1_572_864) {
  throw new Error(`meridian-radar: dossier (${dossierBytes} bytes) exceeds 1.5 MiB cap`);
}
writeFileSync(join(outDir, 'dossier.json'), dossier);
process.stdout.write(`meridian-radar: ranked ${board.length} pre-token protocols (${snapshot.watchlist.length} watchlist) -> ${outDir}\n`);
