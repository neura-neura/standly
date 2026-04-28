<p align="center">
  <img src="apps/desktop/public/standly-favicon.svg" alt="Standly logo" width="120" />
</p>

# Standly

Standly is a local-first ergonomics, active-breaks, and computer-activity tracking platform. It helps a user decide when to stay seated, stand up, walk or move for a few minutes, and pause tracking entirely.

This repository contains the full monorepo for the project:

- Desktop client: Electron + React
- Server API: NestJS + Fastify
- Background worker: Node.js
- Admin panel: React
- Shared packages for domain logic, contracts, UI, backup, and DB schemas

## Project Status

This is a functional prototype / early product build, not a finished production release.

### What already works

- Local-first desktop app with persistent state
- Scientific and custom activity profiles
- Desktop overlay and desktop alert windows
- Local stats and remote stats synchronization
- Server-backed multi-user mode
- Telegram bot integration
- Admin panel for users, stats edits, resets, and user account management
- Export/import backup flows
- Windows installer generation
- Multilingual UI foundation: English, Spanish, Chinese

### What is partially complete

- macOS installer flow is prepared in scripts, but must be built from a real macOS machine
- Windows packaging works, but should still be validated on a clean machine for icon/taskbar polish and installer UX details
- Real-time sync is implemented, but some edge cases still need hardening
- Admin workflows are usable, but still need more polishing and validation around advanced edits

### What is still missing or should be improved

- Full production hardening
- End-to-end QA on fresh machines
- Signed installers and notarization/signing pipeline
- Better automated tests around packaging and desktop runtime behavior
- More robust conflict handling for every sync edge case
- Final UX polish on some desktop and Windows-specific shell behaviors
- Clean CI/CD pipeline for releases

## Monorepo Structure

```text
apps/
  admin-web/      Admin panel
  desktop/        Electron desktop app
  server-api/     NestJS API
  server-worker/  Background worker / Telegram worker

packages/
  backup/         Backup archive helpers
  contracts/      Shared DTOs and Zod schemas
  db/             Drizzle schemas and DB helpers
  domain/         State engine, profiles, stats, science catalog
  i18n/           Shared translations
  ui/             Shared UI primitives

ops/              Service templates and deployment helpers
scripts/          Build and packaging scripts
```

## Main Product Capabilities

### Desktop app

- Runs locally without a server
- Can connect to a remote server later
- Overlay window with live state/timer
- Desktop alert window with actions
- Local persistence for settings, timers, profiles, language, timezone, sounds, shortcuts, and launch settings
- Configurable alert sound, including local audio files
- Global keyboard shortcuts
- Backup export/import

### Server mode

- Multi-user backend
- Remote preferences and profile persistence
- Telegram integration
- Admin editing of user stats and account fields
- Sync and remote state hydration

### Telegram bot

- Start / pause / resume / stop
- Next phase
- Manual states
- Route notifications to desktop / phone / both
- View current phase and stats
- Select built-in or custom profiles
- Help and language commands

### Admin panel

- View users
- Filter and sort users
- Inspect day / week / month stats
- Reset periods
- Edit minutes, email, display name, timezone
- Generate or set temporary passwords

## Scientific Profiles

Standly includes built-in profiles based on real scientific or expert sources. The current embedded defaults include:

- Microbreak 30/3
- Metabolic 30/5 Walk
- Balance 20-8-2
- Progressive Standing

The evidence catalog is embedded in the app and also exposed through the UI.

## Requirements

### General

- Node.js 24+
- pnpm 10+

### For server mode

- PostgreSQL

### Optional

- Docker Desktop / Docker Engine
- Telegram bot token

## Environment Variables

Use `.env.example` as the template.

Important variables include:

- `SERVER_HOST`
- `SERVER_PORT`
- `PUBLIC_BASE_URL`
- `INTERNAL_API_BASE_URL`
- `DATABASE_URL`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `SESSION_COOKIE_SECRET`
- `ADMIN_BOOTSTRAP_TOKEN`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WORKER_SECRET`
- `TELEGRAM_POLLING_ENABLED`
- `CORS_ORIGINS`
- `EXPORT_SIGNING_KEY`

Do not commit `.env` or any real tokens/secrets.

## Local Development

### 1. Install dependencies

```powershell
pnpm install
```

### 2. Create environment file

```powershell
Copy-Item .env.example .env
```

Edit `.env` with your local values.

### 3. Start the full development stack

```powershell
pnpm dev
```

### Useful commands

```powershell
pnpm build
pnpm typecheck
pnpm test
```

## Running With Docker

```powershell
docker compose up -d --build
```

Services:

- API: `http://127.0.0.1:4000`
- Admin panel: `http://127.0.0.1:4173`

Stop:

```powershell
docker compose down
```

## Desktop App

### Development

```powershell
pnpm --filter @standly/desktop dev
```

### Build desktop app

```powershell
pnpm --filter @standly/desktop build
```

## Installer Generation

### Windows installer

Generate a Windows installer:

```powershell
pnpm installer:win
```

This runs:

- desktop build
- Windows packaging
- artifact copy into `release/installers/windows/`

Main script:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-installers.ps1 -Platform win
```

Convenience wrapper:

```powershell
scripts\build-installers.cmd
```

### macOS installer

The macOS installer cannot be generated from Windows. Run this on a real macOS machine:

```bash
./scripts/build-installers.sh -Platform mac
```

or

```bash
pwsh -File ./scripts/build-installers.ps1 -Platform mac
```

The script is already prepared for that flow.

## Authentication and Admin

### User auth

- Register / login from desktop
- Server-backed preferences and profile state
- User can change password from desktop

### Admin auth

The current admin flow is still development-oriented and should be hardened before a real production release.

## Backups

Standly supports backup export/import flows for:

- local desktop data
- server-side user data

These flows are implemented but still need more real-world validation.

## Known Caveats

- Some Windows shell behaviors still need polish
- Packaging has been tested primarily on Windows
- macOS packaging has not been validated from this machine
- Some UX flows are functional but still rough around edges
- The codebase contains real product logic, but should still be treated as pre-1.0

## Publishing Notes

This public repository intentionally excludes:

- `.env`
- local databases
- build artifacts
- temporary screenshots
- local caches

If you clone this repo, use `.env.example` and generate your own local environment file.

## Suggested Next Steps

- Add CI for build / typecheck / test
- Add release workflow for Windows and macOS installers
- Add signed installers and notarization pipeline
- Harden auth / admin flows for production
- Expand automated integration and E2E coverage

## License

No license file has been added yet. If you plan to publish this publicly for reuse, add a license before inviting external contributions.
