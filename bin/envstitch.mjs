#!/usr/bin/env node
import { analyze } from '../src/scanner.mjs';
import { initExample } from '../src/initializer.mjs';
import { renderHuman, renderJson, renderMarkdown, renderSarif } from '../src/reporters.mjs';

const args = process.argv.slice(2);
if (args[0] === '--version' || args[0] === '-v') {
  console.log('0.1.0');
  process.exit(0);
}
const command = args[0] && !args[0].startsWith('-') ? args.shift() : 'scan';

if (command === 'help' || command === '--help' || command === '-h') {
  console.log(`envstitch ${readVersion()}

Find, generate, and validate your environment variable contract.

Usage:
  envstitch scan [path] [options]
  envstitch init [path] [options]

Options:
  --format <human|json|markdown|sarif>  Output format (default: human)
  --strict                       Exit 1 when errors or warnings are found
  --ignore <pattern>             Ignore a variable name (repeatable, supports *)
  --output <file>                Output file for init (default: .env.example)
  --no-secret-check              Disable committed-secret checks
  -h, --help                    Show this help
`);
  process.exit(0);
}

if (!['scan', 'init'].includes(command)) {
  console.error(`Unknown command: ${command}. Run "envstitch --help".`);
  process.exit(2);
}

let scanPath = '.';
let format = 'human';
let outputFile = '.env.example';
const ignores = [];
const dryRun = args.includes('--dry-run');
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--format') format = args[++index] ?? '';
  else if (arg === '--ignore') ignores.push(args[++index] ?? '');
  else if (arg === '--output') outputFile = args[++index] ?? '';
  else if (!arg.startsWith('-')) scanPath = arg;
}
const strict = args.includes('--strict');
const secretCheck = args.includes('--no-secret-check') ? false : undefined;

if (!['human', 'json', 'markdown', 'sarif'].includes(format)) {
  console.error(`Invalid format: ${format}`);
  process.exit(2);
}

try {
  if (command === 'init') {
    const result = await initExample(scanPath, outputFile, { dryRun });
    if (result.changed) console.log(`envstitch: ${dryRun ? 'would add' : 'added'} ${result.added.length} variable(s) to ${result.file}: ${result.added.join(', ')}`);
    else console.log(`envstitch: ${result.file} is already up to date`);
    process.exit(0);
  }
  const result = await analyze(scanPath, { ignores: ignores.filter(Boolean), secretCheck });
  const output = format === 'json' ? renderJson(result) : format === 'markdown' ? renderMarkdown(result) : format === 'sarif' ? renderSarif(result) : renderHuman(result);
  console.log(output);
  if (strict && result.summary.errors + result.summary.warnings > 0) process.exitCode = 1;
} catch (error) {
  console.error(`envstitch: ${error.message}`);
  process.exitCode = 2;
}

function readVersion() {
  return '0.1.0';
}
