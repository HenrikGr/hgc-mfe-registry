import fs from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const registrySchema = JSON.parse(
  fs.readFileSync(new URL('../schemas/registry-v2.schema.json', import.meta.url), 'utf8'),
);
const manifestSchema = JSON.parse(
  fs.readFileSync(new URL('../schemas/remote-manifest-v2.schema.json', import.meta.url), 'utf8'),
);

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validateRegistrySchema = ajv.compile(registrySchema);
const validateManifestSchema = ajv.compile(manifestSchema);

export function emptyRegistry() {
  return {
    schemaVersion: 2,
    slotCatalogVersion: 1,
    applications: {},
    remotes: {},
  };
}

function formatErrors(errors = []) {
  return errors.map((error) => `${error.instancePath || '/'} ${error.message}`).join('; ');
}

export function validateRegistrySnapshot(snapshot) {
  if (!validateRegistrySchema(snapshot)) {
    return {
      valid: false,
      errors: [formatErrors(validateRegistrySchema.errors)],
    };
  }

  const errors = [];
  const remotes = snapshot.remotes ?? {};
  const applications = snapshot.applications ?? {};

  for (const [applicationId, application] of Object.entries(applications)) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(applicationId)) {
      errors.push(`Application ID "${applicationId}" is invalid`);
    }
    if (!remotes[application.remoteKey]) {
      errors.push(`Application "${applicationId}" references unknown Remote "${application.remoteKey}"`);
    }
    if (application.accessPolicyId !== 'public') {
      errors.push(`Application "${applicationId}" references unsupported access policy "${application.accessPolicyId}"`);
    }

    const contributionIds = new Set();
    const applicationMainCount = application.contributions.filter(
      (contribution) => contribution.slotId === 'application.main',
    ).length;
    if (applicationMainCount > 1) {
      errors.push(`Application "${applicationId}" exceeds slot application.main capacity`);
    }

    for (const contribution of application.contributions) {
      if (contributionIds.has(contribution.id)) {
        errors.push(`Duplicate contribution ID "${contribution.id}"`);
      }
      contributionIds.add(contribution.id);
      if (contribution.slotId !== 'application.main') {
        errors.push(`Application "${applicationId}" uses unsupported slot "${contribution.slotId}"`);
      }
      if (contribution.type !== 'remote-mount-v1') {
        errors.push(`Contribution "${contribution.id}" has unsupported type "${contribution.type}"`);
      }

      const remote = remotes[application.remoteKey];
      if (remote) {
        const manifestUrl = remote.active.manifestUrl;
        if (!manifestUrl.startsWith('https://')) {
          errors.push(`Remote "${application.remoteKey}" active manifest URL must use HTTPS`);
        }
      }
    }
  }

  for (const [remoteKey, remote] of Object.entries(remotes)) {
    if (!remote.federationName) {
      errors.push(`Remote "${remoteKey}" has no federation name`);
    }
    if (!remote.active?.version || !remote.active?.manifestUrl) {
      errors.push(`Remote "${remoteKey}" has no active release`);
    }
    if (remote.fallback) {
      if (remote.fallback.version === remote.active.version) {
        errors.push(`Remote "${remoteKey}" fallback must differ from active`);
      }
      if (!isOlderVersion(remote.fallback.version, remote.active.version)) {
        errors.push(`Remote "${remoteKey}" fallback must be older than active`);
      }
      if (!remote.fallback.manifestUrl.startsWith('https://')) {
        errors.push(`Remote "${remoteKey}" fallback manifest URL must use HTTPS`);
      }
    }
  }

  const allContributionIds = [];
  for (const application of Object.values(applications)) {
    allContributionIds.push(...application.contributions.map((contribution) => contribution.id));
  }
  if (new Set(allContributionIds).size !== allContributionIds.length) {
    errors.push('Contribution IDs must be globally unique');
  }

  return { valid: errors.length === 0, errors };
}

export function validateManifestSnapshot(manifest, expected) {
  if (!validateManifestSchema(manifest)) {
    return {
      valid: false,
      errors: [formatErrors(validateManifestSchema.errors)],
    };
  }

  const errors = [];
  if (expected.remoteKey && manifest.remote.key !== expected.remoteKey) {
    errors.push(`Manifest Remote key "${manifest.remote.key}" does not match "${expected.remoteKey}"`);
  }
  if (expected.federationName && manifest.remote.federationName !== expected.federationName) {
    errors.push(
      `Manifest federation name "${manifest.remote.federationName}" does not match "${expected.federationName}"`,
    );
  }
  if (expected.version && manifest.release.version !== expected.version) {
    errors.push(`Manifest version "${manifest.release.version}" does not match "${expected.version}"`);
  }
  if (manifest.release.tag !== `v${manifest.release.version}`) {
    errors.push(`Manifest tag "${manifest.release.tag}" does not match release version`);
  }
  if (!manifest.release.entryUrl.startsWith('https://')) {
    errors.push('Manifest entry URL must use HTTPS');
  }
  if (!manifest.release.entryUrl.includes(`/${manifest.release.tag}/`) &&
      !manifest.release.entryUrl.includes(`/${manifest.release.version}/`)) {
    errors.push('Manifest entry URL does not include the immutable release version or tag');
  }

  return { valid: errors.length === 0, errors };
}

export function semverParts(version) {
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(version);
  if (!match) return null;
  return match.slice(1).map(Number);
}

export function isOlderVersion(candidate, active) {
  const candidateParts = semverParts(candidate);
  const activeParts = semverParts(active);
  if (!candidateParts || !activeParts) return false;
  for (let index = 0; index < 3; index += 1) {
    if (candidateParts[index] !== activeParts[index]) {
      return candidateParts[index] < activeParts[index];
    }
  }
  return false;
}
