import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { emptyRegistry, validateRegistrySnapshot } from '../src/registry.js';
import { applyRegistryOperation } from '../src/operations.js';
import { parseArgs } from './parse-args.mjs';

const args = parseArgs(process.argv.slice(2));
const registryPath = path.resolve(args['registry-file'] ?? 'registry/registry.json');
const operation = args.operation;
if (!operation) throw new Error('Missing --operation');

if (args['expected-revision']) {
  const actualRevision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (actualRevision !== args['expected-revision']) {
    throw new Error(
      `Stale Registry update: expected ${args['expected-revision']} but HEAD is ${actualRevision}`,
    );
  }
}

let current = emptyRegistry();
if (fs.existsSync(registryPath)) {
  current = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
}

const release = (prefix) => ({
  version: args[`${prefix}-version`],
  manifestUrl: args[`${prefix}-manifest-url`],
});

const operationInput = {
  operation,
  remoteKey: args['remote-key'],
  federationName: args['federation-name'],
  version: args.version,
  manifestUrl: args['manifest-url'],
  fallbackMode: args['fallback-mode'],
  fallbackVersion: args['fallback-version'],
  fallbackManifestUrl: args['fallback-manifest-url'],
  applicationId: args['application-id'],
  remoteKeyForApplication: args['remote-key'],
  label: args.label,
  navigationOrder: args['navigation-order'] === undefined
    ? undefined
    : Number(args['navigation-order']),
  accessPolicyId: args['access-policy-id'],
  contributionId: args['contribution-id'],
  slotId: args['slot-id'],
  exposedModule: args['exposed-module'],
  order: args.order === undefined ? undefined : Number(args.order),
  position: args.position === undefined ? undefined : Number(args.position),
};

operationInput.remoteKey = args['remote-key'];
if (operation === 'upsert-application') {
  operationInput.remoteKey = args['application-remote-key'] ?? args['remote-key'];
}

const next = applyRegistryOperation(current, operationInput);
const result = validateRegistrySnapshot(next);
if (!result.valid) throw new Error(result.errors.join('; '));

fs.mkdirSync(path.dirname(registryPath), { recursive: true });
fs.writeFileSync(registryPath, `${JSON.stringify(next, null, 2)}\n`);

console.log(JSON.stringify({
  operation,
  registryFile: registryPath,
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  remotes: Object.keys(next.remotes),
  applications: Object.keys(next.applications),
}, null, 2));
