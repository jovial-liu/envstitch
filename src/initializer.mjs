import fs from 'node:fs/promises';
import path from 'node:path';
import { findUsedVariables } from './scanner.mjs';
import { loadConfig } from './config.mjs';

/**
 * Create or extend an example file using variable names discovered in source.
 * Values are intentionally never copied from any local environment file.
 */
export async function initExample(inputPath = '.', output = '.env.example', options = {}) {
  const { projectRoot, used } = await findUsedVariables(inputPath);
  const config = await loadConfig(projectRoot);
  const destination = path.resolve(projectRoot, output);
  let existing = '';
  try {
    existing = await fs.readFile(destination, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const declared = new Set([...existing.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/gm)].map((match) => match[1]));
  const ignored = (name) => config.ignore.some((pattern) => wildcard(pattern, name));
  const candidates = new Set([...used.keys(), ...config.required]);
  const added = [...candidates].filter((name) => !declared.has(name) && !ignored(name)).sort();
  if (added.length === 0) return { file: path.relative(projectRoot, destination), added, changed: false };

  const prefix = existing.length === 0 ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  const block = `${prefix}# Added by envstitch\n${added.map((name) => `${name}=`).join('\n')}\n`;
  if (!options.dryRun) await fs.writeFile(destination, existing + block, 'utf8');
  return { file: path.relative(projectRoot, destination), added, changed: true, dryRun: Boolean(options.dryRun) };
}

function wildcard(pattern, value) {
  return new RegExp(`^${String(pattern).split('*').map(escapeRegExp).join('.*')}$`, 'i').test(value);
}

function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
