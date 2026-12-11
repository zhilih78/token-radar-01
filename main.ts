// Token launch radar, entrypoint.
//
// The job in one pass: read the sealed DefiLlama snapshot, score every
// pre-token protocol the radar carries, and lay out everything the judge
// reads — the ranked board, the dashboard with its data, the screenshots,
// and the dossier that packages the page for judging.
//
// The scoring itself does not live here. lib/model.ts builds the board and
// the dashboard dataset from one shared model implementation
// (dashboard/model.js), so the numbers on the page and the numbers in
// board.json come from the same code and cannot drift apart. This file is
// only plumbing: arguments in, files out, and a refusal to write a board
// the gate would reject.
//
// Local run:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
// In the sandbox the defaults apply: /input/snapshot.json in, /output out.

import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** Where the entry's own files sit: dashboard/ and screenshots/ live beside this file. */
const repoRoot = dirname(fileURLToPath(import.meta.url));

interface RunPaths {
  snapshotFile: string;
  outputDir: string;
}

/**
 * The two paths a run needs. The snapshot defaults to the sandbox mount and
 * the output to /output; --input and MAKEFUN_OUTPUT_DIR move them for a
 * local run. Anything else on the command line is a mistake worth naming.
 */
function runPaths(argv: string[], env: NodeJS.ProcessEnv): RunPaths {
  let snapshotFile = '/input/snapshot.json';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--input') {
      const next = argv[i + 1];
      if (next === undefined) throw new Error('--input needs a path after it');
      snapshotFile = next;
      i++;
    } else {
      throw new Error(`unknown argument: ${arg} (only --input <snapshot.json> is taken)`);
    }
  }
  const outputDir = env.MAKEFUN_OUTPUT_DIR ?? '/output';
  return { snapshotFile: resolve(snapshotFile), outputDir: resolve(outputDir) };
}

/** Copy one flat directory of the repository into the output, file by file, names kept. */
function copyTree(fromDir: string, toDir: string): number {
  mkdirSync(toDir, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    copyFileSync(join(fromDir, entry.name), join(toDir, entry.name));
    copied++;
  }
  return copied;
}

function main(): void {
  const { snapshotFile, outputDir } = runPaths(process.argv.slice(2), process.env);

  const snapshot = parseSnapshot(readFileSync(snapshotFile, 'utf8'));
  const { board, radar } = buildRadar(snapshot);

  // A board the gate refuses is worse than no board: it would count as a
  // submission and score nothing. Check coverage, ranks, order and farm
  // steps here, while the failure still names its cause.
  const issue = boardIssue(board, snapshot);
  if (issue !== null) throw new Error(`refusing to write this board: ${issue}`);

  mkdirSync(outputDir, { recursive: true });

  // The ranked board itself: one object, rows strongest first.
  writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board }, null, 2)}\n`);

  // The dashboard's whole dataset as one script beside the page, so the
  // page renders from file:// with no fetch and no network.
  writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

  const pageFiles = copyTree(join(repoRoot, 'dashboard'), join(outputDir, 'dashboard'));
  const shots = copyTree(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));

  // The dossier is built last, from the output as it now stands, with the
  // exact caps the gate recomputes it under — byte for byte or it fails.
  const dossier = buildDossier(outputDir, { text_max_bytes: 65536 });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);

  const early = radar.early_size;
  console.log(
    `token radar: ${snapshot.protocols.length} protocols, ${radar.watchlist_size} on the watchlist, ` +
      `${board.length} rows scored (${early} early, ${radar.live_size} live set aside)`,
  );
  console.log(
    `token radar: wrote board.json, data.js, dashboard (${pageFiles} files), ` +
      `screenshots (${shots} images) and dossier.json (${dossier.length} bytes) to ${outputDir}`,
  );
}

main();
