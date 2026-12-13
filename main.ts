// Entry packager for Cindercrest Tactics (Node 22 erasable TypeScript, zero external dependencies).
// Copies static offline game/ and screenshots/ into MAKEFUN_OUTPUT_DIR (default /output),
// validates screenshot format/dimensions and game/ layout, and writes canonical dossier.json via vendor/makefun-game.ts.

import {
  closeSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  readGameTree,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: GAME_PATH_MAX_BYTES,
};

interface ImageMeta {
  name: string;
  format: 'png' | 'jpeg' | 'unknown';
  bytes: number;
  width: number | null;
  height: number | null;
}

function inspectImageDimensions(buf: Buffer): { format: 'png' | 'jpeg' | 'unknown'; width: number | null; height: number | null } {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let i = 2;
    while (i + 8 < buf.length) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { format: 'jpeg', height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
    return { format: 'jpeg', width: null, height: null };
  }
  return { format: 'unknown', width: null, height: null };
}

function collectScreenshotMeta(shotsDir: string): ImageMeta[] {
  if (!existsSync(shotsDir)) return [];
  const names = readdirSync(shotsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
  return names.map((name) => {
    const buf = readFileSync(join(shotsDir, name));
    return { name, bytes: buf.length, ...inspectImageDimensions(buf) };
  });
}

function validateOutputTree(dir: string, caps: DossierCaps): string[] {
  const issues: string[] = [];
  const gameDir = join(dir, 'game');
  const shotsDir = join(dir, 'screenshots');

  if (!existsSync(gameDir) || !lstatSync(gameDir).isDirectory()) {
    issues.push('dossier: game/ is missing or not a directory');
  } else {
    const indexPath = join(gameDir, 'index.html');
    if (!existsSync(indexPath) || !lstatSync(indexPath).isFile()) {
      issues.push('dossier: game/index.html is missing');
    } else if (lstatSync(indexPath).size > INDEX_HTML_MAX_BYTES) {
      issues.push(`dossier cap: game/index.html exceeds ${INDEX_HTML_MAX_BYTES} bytes`);
    }
  }

  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  const shots = collectScreenshotMeta(shotsDir);
  if (shots.length === 0) issues.push('dossier: screenshots/ has no images');
  if (shots.length > maxShots) issues.push(`dossier cap: screenshots/ has ${shots.length} images (max ${maxShots})`);
  for (const shot of shots) {
    if (shot.format === 'unknown') {
      const head = Buffer.alloc(8);
      const fd = openSync(join(shotsDir, shot.name), 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      issues.push(`dossier: screenshots/${shot.name} is neither PNG nor JPEG`);
    }
    if (shot.bytes > maxShotBytes) {
      issues.push(`dossier cap: screenshots/${shot.name} is ${shot.bytes} bytes (max ${maxShotBytes})`);
    }
    if (shot.width !== null && shot.height !== null) {
      const longSide = Math.max(shot.width, shot.height);
      const shortSide = Math.min(shot.width, shot.height);
      if (longSide > 1280 || shortSide < 480) {
        issues.push(`screenshot dimensions: screenshots/${shot.name} is ${shot.width}x${shot.height}`);
      }
    }
  }
  return issues;
}

function packageEntry(): void {
  mkdirSync(outDir, { recursive: true });
  cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });

  const outShots = join(outDir, 'screenshots');
  mkdirSync(outShots, { recursive: true });
  if (existsSync(join(here, 'screenshots'))) {
    cpSync(join(here, 'screenshots'), outShots, { recursive: true });
  }

  try {
    const dossierBytes = buildDossier(outDir, CAPS);
    writeFileSync(join(outDir, 'dossier.json'), dossierBytes);

    if (process.env.MAKEFUN_OUTPUT_DIR) {
      const tree = readGameTree(join(outDir, 'game'), {
        game_max_files: CAPS.game_max_files,
        game_max_bytes: CAPS.game_max_bytes,
        game_path_max_bytes: CAPS.game_path_max_bytes,
      });
      const shots = collectScreenshotMeta(outShots);
      const parsed = JSON.parse(Buffer.from(dossierBytes).toString('utf8'));
      const textBytes = Buffer.byteLength(parsed.text ?? '', 'utf8');
      console.log(
        JSON.stringify(
          {
            entry: 'Cindercrest Tactics',
            outDir,
            sources: tree.files.filter((f) => f.cls === 'source').length,
            gameBytes: tree.totalBytes,
            dossierTextBytes: textBytes,
            dossierTextCap: CAPS.text_max_bytes,
            screenshots: shots.map((s) => ({
              name: s.name,
              dims: s.width && s.height ? `${s.width}x${s.height}` : 'unknown',
              bytes: s.bytes,
            })),
          },
          null,
          2,
        ),
      );
    }
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    const issues = validateOutputTree(outDir, CAPS);
    console.error([...issues, `buildDossier: ${err.message}`].join('\n'));
    process.exitCode = 1;
  }
}

packageEntry();
