/**
 * Environment file loading.
 *
 * Next.js loads `.env.local` from the Next.js app directory; the eve agent
 * process has its own conventions. BuyWise keeps a single `.env.local` at the
 * repository root, so both processes read it through this module. Values that
 * are already in `process.env` always win — a real environment variable beats
 * a file.
 *
 * The file is parsed by hand: a dependency-free reader keeps the install list
 * short and the format is a simple `KEY=value` list.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { projectRoot } from "./paths.js";

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  // Strip a trailing inline comment from an unquoted value.
  const hash = trimmed.indexOf(" #");
  return hash === -1 ? trimmed : trimmed.slice(0, hash).trim();
}

function parseEnvFile(contents: string): Record<string, string> {
  const out: Record<string, string> = {};

  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;

    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;

    const key = trimmed.slice(0, separator).trim();
    if (key === "") continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    out[key] = unquote(trimmed.slice(separator + 1));
  }

  return out;
}

/** Load `.env.local` (and `.env`) from the repository root, once. */
export function loadProjectEnv(): void {
  for (const fileName of [".env.local", ".env"]) {
    const path = join(projectRoot, fileName);
    if (!existsSync(path)) continue;

    let parsed: Record<string, string>;
    try {
      parsed = parseEnvFile(readFileSync(path, "utf8"));
    } catch {
      continue;
    }

    for (const [key, value] of Object.entries(parsed)) {
      const existing = process.env[key];
      if (existing === undefined || existing.trim() === "") {
        process.env[key] = value;
      }
    }
  }
}
