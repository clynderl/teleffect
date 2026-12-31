# Installation

Build Teleffect from source with Node.js 24.12 or newer and pnpm 12.29.0. The package is distributed here as source. The following steps produce a local installable archive without publishing anything.

## Build the package

```bash
git clone https://github.com/clynderl/teleffect.git
cd teleffect
pnpm install --frozen-lockfile
pnpm verify
pnpm pack:release
```

The pack command writes `dist/teleffect-0.1.0.tgz` and a SHA-256 checksum. Record the Git commit and checksum alongside the archive you approve. To exercise an installation in a temporary project, run `pnpm test:package`.

## Start a project

From the cloned repository, create a sibling directory. Copy the verified archive into it so the lockfile has a portable local dependency.

```bash
mkdir ../my-bot
cp dist/teleffect-0.1.0.tgz ../my-bot/
cd ../my-bot
printf '{"name":"my-bot","private":true,"type":"module"}\n' > package.json
pnpm add ./teleffect-0.1.0.tgz effect@4.2.3
pnpm add -D typescript@7.1.2
mkdir -p src/handlers
pnpm exec teleffect --version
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
