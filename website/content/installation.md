# Installation

Use Node.js 24.12 or newer. The [teleffect package on npm](https://www.npmjs.com/package/teleffect) includes the framework, compiler, CLI and TypeScript declarations. Install Effect in the same project.

## Start a project

These commands use pnpm 12.29.0 and create a new ESM project.

```bash
mkdir my-bot
cd my-bot
printf '{"name":"my-bot","private":true,"type":"module"}\n' > package.json
pnpm add teleffect@0.3.0 effect@4.2.3
pnpm add -D typescript@7.1.2
mkdir -p src/handlers
pnpm exec teleffect --version
```

If your workspace enforces a minimum release age, wait for the approved window before installing a new version.

For an existing npm project with `"type": "module"`, install with npm instead. Use `npx teleffect` and `npx tsc` for the CLI commands in this guide.

```bash
npm install teleffect@0.3.0 effect@4.2.3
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
git clone --branch v0.3.0 https://github.com/clynderl/teleffect.git
cd teleffect
pnpm install --frozen-lockfile
pnpm verify
pnpm test:package
```

The build writes `dist/teleffect-0.3.0.tgz`, `dist/teleffect-nuxt-0.3.0.tgz` and their SHA-256 checksums. Copy the core archive into the consumer project and run `pnpm add ./teleffect-0.3.0.tgz effect@4.2.3`. The core package includes [React hooks](/docs/react). Install the [Nuxt module](/docs/nuxt) separately in Nuxt applications.

## Verify a download

Download an archive and the matching `.sha256` file from [GitHub Release v0.3.0](https://github.com/clynderl/teleffect/releases/tag/v0.3.0). In the download directory, run `sha256sum -c teleffect-0.3.0.tgz.sha256` for the core package or `sha256sum -c teleffect-nuxt-0.3.0.tgz.sha256` for the module.
