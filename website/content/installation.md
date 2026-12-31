# Installation

Use Node.js 24.12 or newer. The [teleffect package on npm](https://www.npmjs.com/package/teleffect) includes the framework, compiler, CLI and TypeScript declarations. Install Effect in the same project.

## Start a project

These commands use pnpm 12.29.0 and create a new ESM project.

```bash
mkdir my-bot
cd my-bot
printf '{"name":"my-bot","private":true,"type":"module"}\n' > package.json
pnpm add --allow-build=esbuild teleffect@0.1.0 effect@4.2.3
pnpm add -D typescript@7.1.2
mkdir -p src/handlers
pnpm exec teleffect --version
```

The command allows esbuild to set up its native binary. If your workspace enforces a minimum release age, wait for the approved window before installing a new version.

For an existing npm project with `"type": "module"`, install with npm instead. Use `npx teleffect` and `npx tsc` for the CLI commands in this guide.

```bash
npm install teleffect@0.1.0 effect@4.2.3
npm install -D typescript@7.1.2
```

## Configure TypeScript

Save this as `tsconfig.json`. The SDK types describe globals in the Telegram isolate. Keep browser and Node tooling in separate TypeScript projects.

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "target": "ES2025",
    "lib": ["ES2025"],
    "types": ["teleffect/sdk-types"],
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src/**/*.ts"]
}
```

Now [write your first handler](/docs/first-bot). You can finish the entire local setup without Telegram credentials.

## Build from source

To audit or modify Teleffect, build a local archive from the repository with pnpm 12.29.0.

```bash
git clone https://github.com/clynderl/teleffect.git
cd teleffect
pnpm install --frozen-lockfile
pnpm verify
pnpm test:package
```

This produces `dist/teleffect-0.1.0.tgz` and a SHA-256 checksum. Copy the archive into the consumer project and replace `teleffect@0.1.0` with `./teleffect-0.1.0.tgz` in the install command. Record the commit and checksum alongside the archive.
