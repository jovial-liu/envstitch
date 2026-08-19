import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from './config.mjs';

const SOURCE_EXTENSIONS = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.vue', '.svelte',
  '.py', '.go', '.rb', '.php', '.java', '.kt', '.rs', '.sh', '.bash', '.zsh'
]);
const INFRA_EXTENSIONS = new Set(['.yml', '.yaml']);
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', '.turbo', 'vendor']);
const ENV_FILE = /^\.env(?:\..+)?$/;
const SECRET_NAME = /(secret|token|password|passwd|private|credential|api[_-]?key|auth)/i;
const PLACEHOLDER = /^(?:$|your[_-].*|change[_-].*|replace[_-].*|<.*>|\*+$|xxx+|example|dummy|null|undefined)$/i;

export async function analyze(inputPath = '.', options = {}) {
  const discovered = await findUsedVariables(inputPath);
  const { projectRoot, sourceFiles, used } = discovered;
  const config = await loadConfig(projectRoot);
  const files = await walk(projectRoot);
  const envFiles = files.filter((file) => ENV_FILE.test(path.basename(file)));
  const declarations = new Map();
  const findings = [];

  for (const file of envFiles) {
    const text = await fs.readFile(file, 'utf8');
    for (const item of parseEnv(text)) {
      if (!declarations.has(item.name)) declarations.set(item.name, []);
      declarations.get(item.name).push({ ...item, file: relative(projectRoot, file) });
      if ((options.secretCheck ?? config.secretCheck ?? true) && isRealSecret(item.name, item.value) && !isExampleFile(file)) {
        findings.push({ type: 'secret', severity: 'error', name: item.name, file: relative(projectRoot, file), line: item.line, message: 'Possible secret committed to an env file' });
      }
    }
  }

  const exampleVars = new Set([...declarations.entries()].filter(([, items]) => items.some((item) => isExampleFile(item.file))).map(([name]) => name));
  const baseline = exampleVars.size > 0 ? exampleVars : new Set(declarations.keys());
  const ignored = (name) => [...config.ignore, ...(options.ignores ?? [])].some((pattern) => wildcard(pattern, name));

  for (const [name, locations] of used) {
    if (!baseline.has(name) && !ignored(name)) {
      const first = locations[0];
      findings.push({ type: 'missing', severity: 'error', name, file: first.file, line: first.line, message: `Used in source but missing from ${exampleVars.size ? '.env.example' : 'an env file'}` });
    }
  }

  for (const [name, locations] of declarations) {
    if (exampleVars.has(name) && !used.has(name) && !ignored(name)) {
      const first = locations.find((item) => isExampleFile(item.file)) ?? locations[0];
      findings.push({ type: 'unused', severity: 'warning', name, file: first.file, line: first.line, message: 'Declared but not referenced by scanned source files' });
    }
  }

  for (const name of config.required) {
    if (!baseline.has(name) && !ignored(name)) {
      findings.push({ type: 'required', severity: 'error', name, file: config.file ?? '.envstitch.json', line: 1, message: 'Required by project config but missing from the environment contract' });
    }
  }

  findings.sort((a, b) => a.severity.localeCompare(b.severity) || a.name.localeCompare(b.name));
  const summary = {
    errors: findings.filter((item) => item.severity === 'error').length,
    warnings: findings.filter((item) => item.severity === 'warning').length,
    used: used.size,
    declared: declarations.size,
    sourceFiles: sourceFiles.length,
    envFiles: envFiles.length
  };
  return { root: projectRoot, findings, summary };
}

export async function findUsedVariables(inputPath = '.') {
  const root = path.resolve(inputPath);
  const stat = await fs.stat(root);
  const projectRoot = stat.isDirectory() ? root : path.dirname(root);
  const files = stat.isDirectory() ? await walk(root) : [root];
  const sourceFiles = files.filter((file) => isScannable(file));
  const used = new Map();
  for (const file of sourceFiles) {
    const text = await fs.readFile(file, 'utf8');
    collectUsed(text, file, projectRoot, used);
  }
  return { projectRoot, sourceFiles, used };
}

async function walk(dir) {
  const result = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await walk(full));
    else result.push(full);
  }
  return result;
}

function collectUsed(text, file, projectRoot, used) {
  const patterns = [
    /process\.env\.([A-Z][A-Z0-9_]*)/g,
    /process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g,
    /import\.meta\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /(?:Deno\.env\.get|Bun\.env\.get|env)\(\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\)/g,
    /Bun\.env\.([A-Z][A-Z0-9_]*)/g,
    /os\.(?:getenv|environ\.get)\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
    /os\.environ\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /os\.Getenv\(\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\)/g,
    /ENV(?:\.fetch)?\(\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\)/g,
    /ENV\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /(?:getenv|System\.getenv)\(\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\)/g,
    /\$_ENV\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /(?:std::)?env::(?:var|var_os)!?\(\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\)/g
  ];
  if (isInfraFile(file)) {
    patterns.push(
      /\$\{\{\s*(?:secrets|vars|env)\.([A-Z][A-Z0-9_]*)\s*\}\}/g,
      /\$\{([A-Z][A-Z0-9_]*)(?::-[^}]*)?\}/g,
      /(?:^|\n)\s*ARG\s+([A-Z][A-Z0-9_]*)(?:\s|=)/gm
    );
  }
  for (const regex of patterns) {
    for (const match of text.matchAll(regex)) {
      const name = match[1];
      if (!used.has(name)) used.set(name, []);
      used.get(name).push({ file: relative(projectRoot, file), line: lineNumber(text, match.index) });
    }
  }
}

function parseEnv(text) {
  const items = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*(?:#.*)?$/);
    if (match) items.push({ name: match[1], value: unquote(match[2]), line: index + 1 });
  });
  return items;
}

function isScannable(file) {
  return SOURCE_EXTENSIONS.has(path.extname(file)) || INFRA_EXTENSIONS.has(path.extname(file)) || isInfraFile(file);
}

function isInfraFile(file) {
  const base = path.basename(file);
  const normalized = file.split(path.sep).join('/');
  return base === 'Dockerfile' || base === 'Containerfile' || base.startsWith('docker-compose') || normalized.includes('/.github/workflows/');
}

function isExampleFile(file) { return String(file).endsWith('.env.example') || String(file).endsWith('.env.template'); }
function isRealSecret(name, value) { return SECRET_NAME.test(name) && !PLACEHOLDER.test(value); }
function unquote(value) { return value.replace(/^['"]|['"]$/g, ''); }
function lineNumber(text, index) { return text.slice(0, index).split('\n').length; }
function relative(root, file) { return path.relative(root, file) || path.basename(file); }
function wildcard(pattern, value) { return new RegExp(`^${String(pattern).split('*').map(escapeRegExp).join('.*')}$`, 'i').test(value); }
function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
