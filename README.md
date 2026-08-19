# envstitch

![CI](https://github.com/jovial-liu/envstitch/actions/workflows/ci.yml/badge.svg)
![Release](https://img.shields.io/github/v/release/jovial-liu/envstitch?label=release)
![License](https://img.shields.io/badge/license-MIT-blue)

Zero-config environment variable contract checks for polyglot projects.

> Your code is the source of truth. Your `.env.example` should be generated from it—not maintained by memory.

`envstitch` catches the small configuration mistakes that become long debugging sessions:

- a variable used in code but missing from `.env.example`
- a stale variable declared in the example contract
- a real-looking secret committed to `.env`, `.env.local`, or another environment file
- drift across local and CI configuration before it reaches production

It is local-first, dependency-free, and designed to run in seconds in a pre-commit hook or GitHub Actions.

## Quick start

```bash
npx --yes github:jovial-liu/envstitch scan
```

Generate a safe contract from the variables used by your source files:

```bash
npx --yes github:jovial-liu/envstitch init
```

`init` creates `.env.example` or appends only missing variable names. It never reads values from `.env`, `.env.local`, or your shell environment.

Example output:

```text
 envstitch  Environment contract report
 12 source files · 2 env files · 6 used · 7 declared

 ✗ DATABASE_URL  src/db.ts:4
   Used in source but missing from .env.example
 ⚠ OLD_FEATURE_FLAG  .env.example:8
   Declared but not referenced by scanned source files
 ✗ STRIPE_SECRET_KEY  .env:3
   Possible secret committed to an env file

 2 errors · 1 warnings
```

## CI

Add this to `.github/workflows/envstitch.yml`:

```yaml
name: Environment contract

on:
  pull_request:
  push:
    branches: [main]

jobs:
  envstitch:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npx --yes github:jovial-liu/envstitch scan --strict
```

Or use envstitch directly as a reusable action after publishing this repository:

```yaml
- uses: jovial-liu/envstitch@v1
  with:
    strict: true
```

`--strict` exits with code `1` when a finding exists. Without it, `envstitch` is useful as a non-blocking report in local development.

## Commands and options

```bash
envstitch scan [path]

  --format human|json|markdown|sarif  Choose the output format
  --strict                      Fail when errors or warnings exist
  --ignore TEST_*               Ignore a variable name (repeatable, `*` supported)
  --no-secret-check             Disable committed-secret checks
  --output <file>               Output file for init (default: .env.example)
  --dry-run                     Show init changes without writing a file
```

The scanner recognizes common access patterns across JavaScript/TypeScript, Python, Go, Ruby, PHP, Java/Kotlin, Rust, shell, Docker, Compose, and GitHub Actions:

```ts
process.env.DATABASE_URL
process.env["REDIS_URL"]
import.meta.env.VITE_PUBLIC_API
Deno.env.get("PORT")
Bun.env.FEATURE_FLAG
os.getenv("DATABASE_URL")
os.Getenv("PORT")
ENV.fetch("API_TOKEN")
System.getenv("JAVA_HOME")
std::env::var!("RUST_LOG")
${DATABASE_URL}
${{ secrets.PRODUCTION_TOKEN }}
ARG BUILD_VERSION
```

It scans common source extensions and ignores `.git`, `node_modules`, build output, coverage, and common vendor directories.

## Project configuration

For team-wide rules, commit `.envstitch.json`:

```json
{
  "required": ["PORT", "DATABASE_URL"],
  "ignore": ["NEXT_PUBLIC_*", "TEST_*"],
  "secretCheck": true
}
```

`required` is useful for runtime-only values that do not appear in application source. CLI flags still override project configuration.

## Why envstitch?

Environment variables are an implicit API. The application consumes them, `.env.example` documents them, CI injects them, and deployment systems provide them. Most projects do not check that those four surfaces agree.

`envstitch` treats the example file as a lightweight contract, so teams can review configuration changes in the same pull request as code changes—without sending source code or secrets to a third-party service.

For GitHub Code Scanning, write a SARIF report and upload it with the standard action:

```yaml
- run: npx --yes github:jovial-liu/envstitch scan --format sarif > envstitch.sarif
- uses: github/codeql-action/upload-sarif@v3
  if: always()
  with:
    sarif_file: envstitch.sarif
```

## Development

Requires Node.js 18 or newer. There are no runtime dependencies.

```bash
git clone https://github.com/jovial-liu/envstitch.git
cd envstitch
npm test
npm run lint
node bin/envstitch.mjs scan .
```

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the project principles and a short development checklist.

## Roadmap

- framework-aware adapters for Next.js, Vite, Nuxt, and Astro
- optional schema comments such as `# envstitch:type=url`
- pre-commit integration and SARIF output
- baseline files for intentionally unused variables
- editor diagnostics through a language server

## License

MIT © envstitch contributors
