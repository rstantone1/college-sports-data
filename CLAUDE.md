# Working on this repo
Read README.md and docs/HANDOFF.md first.

## Rules
- THIS REPO IS PUBLIC. No keys, no screenshots, no private data, nothing about any other project.
- Betting research stays in scratch/ (gitignored).
- All wording on the site is for the public: no internal notes, no jargon.
- Every pick is graded and the record is shown, good or bad. Never present an untested idea as an edge.

## Commands
Data layer (repo root):
    npm install && npm run typecheck
    npx tsx src/cli.ts status
Website:
    cd web && npm install && npm run build

## Deploying
Build and deploy ONLY from web/. Deploying the repo root breaks the site.
The site is unlisted (noindex). Do not turn indexing on without the owner saying so.

## Never
- Commit .env. Secrets are GitHub repository secrets: DATABASE_URL, ODDS_API_KEY, CFBD_API_KEY.
