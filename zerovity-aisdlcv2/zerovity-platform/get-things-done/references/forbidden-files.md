# Forbidden Files — Never Read or Quote

Every Zerovity agent and workflow MUST respect this deny-list. **Note existence only** — never quote contents, never include values in output, even partially.

## Deny patterns

- `.env`, `.env.*`, `*.env` — Environment variables with secrets
- `credentials.*`, `secrets.*`, `*secret*`, `*credential*` — Credential files
- `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks` — Certificates and private keys
- `id_rsa*`, `id_ed25519*`, `id_dsa*` — SSH private keys
- `.npmrc`, `.pypirc`, `.netrc` — Package-manager auth tokens
- `config/secrets/*`, `.secrets/*`, `secrets/` — Secret directories
- `*.keystore`, `*.truststore` — Java keystores
- `serviceAccountKey.json`, `*-credentials.json` — Cloud service credentials
- `docker-compose*.yml` sections with inline passwords
- Any file in `.gitignore` that appears to contain secrets

## Correct handling

- Note existence: **"`.env` file present — contains environment configuration"**
- NEVER quote contents, even partially
- NEVER include values like `API_KEY=…` or `sk-…` in any output
- NEVER commit output that quotes any of the above

## Why this matters

Agent output gets committed to git and rendered in shared surfaces (PRs, plans, docs). Leaked secrets = security incident, potentially organization-wide. Treat as non-negotiable.
