# HGC MFE Registry

The central HGC-AB MFE Registry repository owns Registry V2 data and controlled
registration, activation, rollback and application/contribution operations.
The Registry selects active and optional fallback Remote releases; Remote
workflows publish releases, but do not activate or roll back selections.

## State and schema

- `registry/registry.json` is the only runtime Registry document.
- `schemas/registry-v2.schema.json` defines structural Registry V2 validation.
- `schemas/remote-manifest-v2.schema.json` defines structural per-release
  manifest validation.

The Host and Registry workflows reject legacy Schema V1. Unknown properties and
unknown schema versions are not accepted.

## Controlled operations

Use the `registry:update` GitHub Actions workflow_dispatch operation. The
workflow validates the complete resulting snapshot before creating a pull
request. It uses a registry-wide concurrency group and an expected base
revision for stale-update protection.

Supported operations:

- `register`
- `activate`
- `rollback`
- `set-fallback`
- `clear-fallback`
- `upsert-application`
- `remove-application`
- `upsert-contribution`
- `remove-contribution`
- `move-contribution`

## Validation

```sh
npm ci
npm test
npm run validate
```
