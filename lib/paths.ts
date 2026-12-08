/**
 * Project paths.
 *
 * BuyWise runs two processes against one repository: the Next.js server and
 * the eve agent that `eve/next` starts alongside it. They must agree on where
 * the SQLite file lives, so both resolve it from the repository root rather
 * than from the current working directory, which differs between them.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

function findProjectRoot(): string {
  let dir = process.cwd();

  for (let depth = 0; depth < 10; depth += 1) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string };
        if (parsed.name === "buywise") return dir;
      } catch {
        // A malformed package.json is not the marker; keep walking up.
      }
    }

    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  return process.cwd();
}

export const projectRoot = findProjectRoot();

/** Resolve a path relative to the repository root. */
export function fromRoot(...segments: string[]): string {
  return resolve(projectRoot, ...segments);
}
