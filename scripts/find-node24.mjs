/**
 * Find a Node.js 24 or newer on this machine.
 *
 * eve 1.10's CLI declares `engines.node: ">=24"` and refuses to start below
 * it. This module looks for one that is already installed, so the app can be
 * run under it:
 *
 *   1. the Node already running the script, if it is new enough;
 *   2. $BUYWISE_NODE24 — a Node 24+ you have chosen explicitly;
 *   3. a Node 24+ in the usual install locations (Program Files, nvm, fnm,
 *      volta, scoop, Homebrew).
 *
 * It never goes looking for binaries it did not find installed — that is your
 * decision, not this script's.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";

export const MINIMUM_MAJOR = 24;

/** The major version of a Node binary, or null when it cannot be read. */
export function majorOf(binary) {
  try {
    const out = execFileSync(binary, ["-p", "process.versions.node"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const major = Number.parseInt(out.trim().split(".")[0], 10);
    return Number.isInteger(major) ? major : null;
  } catch {
    return null;
  }
}

/** Every Node binary worth trying, in the order described above. */
export function candidates() {
  const found = [];

  const add = (binary) => {
    if (binary && existsSync(binary) && !found.includes(binary)) found.push(binary);
  };

  add(process.execPath);
  add(process.env.BUYWISE_NODE24);

  const home = homedir();
  for (const path of [
    "C:\\Program Files\\nodejs\\node.exe",
    join(home, "AppData", "Local", "Programs", "nodejs", "node.exe"),
    join(home, "AppData", "Roaming", "nvm", "v24.0.0", "node.exe"),
    join(home, "AppData", "Local", "Volta", "bin", "node.exe"),
    join(home, ".volta", "bin", "node.exe"),
    join(home, ".fnm", "node-versions", "v24.0.0", "installation", "node.exe"),
    join(home, "scoop", "apps", "nodejs-lts", "current", "node.exe"),
    "/usr/local/bin/node",
    "/opt/homebrew/bin/node",
  ]) {
    add(path);
  }

  return found;
}

/** The newest installed Node that is at least MINIMUM_MAJOR, or null. */
export function findNode24() {
  const usable = candidates()
    .map((binary) => ({ binary, major: majorOf(binary) }))
    .filter((entry) => entry.major !== null && entry.major >= MINIMUM_MAJOR)
    .sort((a, b) => b.major - a.major);

  return usable.length > 0 ? usable[0] : null;
}
