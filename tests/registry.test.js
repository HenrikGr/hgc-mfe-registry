import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { emptyRegistry, validateRegistrySnapshot, validateManifestSnapshot } from '../src/registry.js';
import { applyRegistryOperation } from '../src/operations.js';

const validRegistry = JSON.parse(
  fs.readFileSync(new URL('../fixtures/registry-valid.json', import.meta.url), 'utf8'),
);
const invalidRegistry = JSON.parse(
  fs.readFileSync(new URL('../fixtures/registry-invalid-unknown-remote.json', import.meta.url), 'utf8'),
);
const validManifest = JSON.parse(
  fs.readFileSync(new URL('../fixtures/remote-manifest-v2-valid.json', import.meta.url), 'utf8'),
);

describe('Registry V2 validation', () => {
  it('accepts a valid complete snapshot', () => {
    expect(validateRegistrySnapshot(validRegistry)).toEqual({ valid: true, errors: [] });
  });

  it('rejects unknown application Remote references', () => {
    const result = validateRegistrySnapshot(invalidRegistry);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('unknown Remote');
  });

  it('rejects fallback newer than active', () => {
    const snapshot = structuredClone(validRegistry);
    snapshot.remotes.fixtureRemote.fallback.version = '3.0.0';
    snapshot.remotes.fixtureRemote.fallback.manifestUrl =
      'https://github.com/HenrikGr/fixture/releases/download/v3.0.0/remote-manifest.json';
    const result = validateRegistrySnapshot(snapshot);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('fallback must be older');
  });

  it('validates manifest identity and release consistency', () => {
    expect(validateManifestSnapshot(validManifest, {
      remoteKey: 'fixtureRemote',
      federationName: 'fixtureRemote',
      version: '2.0.0',
    })).toEqual({ valid: true, errors: [] });
  });

  it('rejects legacy schema V1', () => {
    const result = validateRegistrySnapshot({ schemaVersion: 1 });
    expect(result.valid).toBe(false);
  });
});

describe('controlled Registry operations', () => {
  it('registers and preserves a complete snapshot', () => {
    const next = applyRegistryOperation(emptyRegistry(), {
      operation: 'register',
      remoteKey: 'fixtureRemote',
      federationName: 'fixtureRemote',
      version: '1.0.0',
      manifestUrl:
        'https://github.com/HenrikGr/fixture/releases/download/v1.0.0/remote-manifest.json',
      fallbackMode: 'clear',
      applicationId: 'fixture-app',
      label: 'Fixture',
      navigationOrder: 100,
      accessPolicyId: 'public',
      contributionId: 'fixture-main',
      slotId: 'application.main',
      exposedModule: './mount',
      order: 100,
    });
    expect(next.remotes.fixtureRemote.active.version).toBe('1.0.0');
  });

  it('activates a later release and retains fallback explicitly', () => {
    const registered = applyRegistryOperation(emptyRegistry(), {
      operation: 'register',
      remoteKey: 'fixtureRemote',
      federationName: 'fixtureRemote',
      version: '1.0.0',
      manifestUrl:
        'https://github.com/HenrikGr/fixture/releases/download/v1.0.0/remote-manifest.json',
      fallbackMode: 'clear',
      applicationId: 'fixture-app',
      label: 'Fixture',
      navigationOrder: 100,
      accessPolicyId: 'public',
      contributionId: 'fixture-main',
      slotId: 'application.main',
      exposedModule: './mount',
      order: 100,
    });
    const activated = applyRegistryOperation(registered, {
      operation: 'activate',
      remoteKey: 'fixtureRemote',
      federationName: 'fixtureRemote',
      version: '2.0.0',
      manifestUrl:
        'https://github.com/HenrikGr/fixture/releases/download/v2.0.0/remote-manifest.json',
      fallbackMode: 'select',
      fallbackVersion: '1.0.0',
      fallbackManifestUrl:
        'https://github.com/HenrikGr/fixture/releases/download/v1.0.0/remote-manifest.json',
    });
    expect(activated.remotes.fixtureRemote.active.version).toBe('2.0.0');
    expect(activated.remotes.fixtureRemote.fallback.version).toBe('1.0.0');
  });

  it('rolls back and does not change unrelated remotes', () => {
    const snapshot = structuredClone(validRegistry);
    snapshot.remotes.otherRemote = {
      federationName: 'otherRemote',
      active: {
        version: '1.0.0',
        manifestUrl:
          'https://github.com/HenrikGr/other/releases/download/v1.0.0/remote-manifest.json',
      },
    };
    const next = applyRegistryOperation(snapshot, {
      operation: 'rollback',
      remoteKey: 'fixtureRemote',
      federationName: 'fixtureRemote',
      version: '1.0.0',
      manifestUrl:
        'https://github.com/HenrikGr/fixture/releases/download/v1.0.0/remote-manifest.json',
      fallbackMode: 'clear',
    });
    expect(next.remotes.fixtureRemote.active.version).toBe('1.0.0');
    expect(next.remotes.otherRemote).toEqual(snapshot.remotes.otherRemote);
  });

  it('updates application contributions deterministically', () => {
    const next = applyRegistryOperation(validRegistry, {
      operation: 'upsert-contribution',
      applicationId: 'fixture-app',
      contributionId: 'fixture-main',
      slotId: 'application.main',
      exposedModule: './mount',
      order: 200,
    });
    expect(next.applications['fixture-app'].contributions).toHaveLength(1);
    expect(next.applications['fixture-app'].contributions[0].order).toBe(200);
  });
});
