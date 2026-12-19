import fs from 'node:fs';
import path from 'node:path';
import { validateRegistrySnapshot, validateManifestSnapshot } from '../src/registry.js';
import { parseArgs } from './parse-args.mjs';

const args = parseArgs(process.argv.slice(2));
const registryPath = path.resolve(args['registry-file'] ?? 'registry/registry.json');

if (!fs.existsSync(registryPath)) {
  throw new Error(`Registry document not found: ${registryPath}`);
}

const snapshot = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
const snapshotResult = validateRegistrySnapshot(snapshot);
if (!snapshotResult.valid) {
  throw new Error(`Registry validation failed: ${snapshotResult.errors.join('; ')}`);
}

const manifestLoader = args['validate-manifest-urls'] ? async (url) => {
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Manifest request failed: ${response.status} ${url}`);
  return response.json();
} : null;

if (manifestLoader) {
  for (const [remoteKey, remote] of Object.entries(snapshot.remotes)) {
    for (const [kind, release] of [['active', remote.active], ['fallback', remote.fallback]].filter(([, value]) => value)) {
      let manifest;
      try {
        manifest = await manifestLoader(release.manifestUrl);
      } catch (error) {
        throw new Error(`Could not validate ${kind} manifest for "${remoteKey}": ${error.message}`);
      }
      const result = validateManifestSnapshot(manifest, {
        remoteKey,
        federationName: remote.federationName,
        version: release.version,
      });
      if (!result.valid) {
        throw new Error(
          `Manifest validation failed for "${remoteKey}" ${kind}: ${result.errors.join('; ')}`,
        );
      }
    }
  }
}

console.log(JSON.stringify({
  registryFile: registryPath,
  remotes: Object.keys(snapshot.remotes).length,
  applications: Object.keys(snapshot.applications).length,
  manifestUrlsValidated: Boolean(manifestLoader),
}, null, 2));
