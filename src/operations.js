import { validateRegistrySnapshot } from './registry.js';
import { emptyRegistry } from './registry.js';

function requireVersion(version) {
  if (!/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version ?? '')) {
    throw new Error(`Invalid SemVer "${version}"`);
  }
}

function requireHttps(url, label) {
  if (!url || !url.startsWith('https://')) {
    throw new Error(`${label} must use HTTPS`);
  }
}

function requireRemote(snapshot, remoteKey) {
  const remote = snapshot.remotes[remoteKey];
  if (!remote) throw new Error(`Unknown Remote "${remoteKey}"`);
  return remote;
}

function requireApplication(snapshot, applicationId) {
  const application = snapshot.applications[applicationId];
  if (!application) throw new Error(`Unknown application "${applicationId}"`);
  return application;
}

function setFallback(snapshot, remoteKey, mode, release) {
  const remote = requireRemote(snapshot, remoteKey);
  if (mode === 'retain') return snapshot;
  if (mode === 'clear') {
    delete remote.fallback;
    return snapshot;
  }
  if (mode !== 'select') {
    throw new Error(`Unknown fallback mode "${mode}"`);
  }
  requireVersion(release.version);
  requireHttps(release.manifestUrl, 'Fallback manifest URL');
  remote.fallback = structuredClone(release);
  return snapshot;
}

export function applyRegistryOperation(current, operation) {
  const snapshot = current ?? emptyRegistry();

  switch (operation.operation) {
    case 'register':
    case 'activate':
    case 'rollback': {
      const remoteKey = operation.remoteKey;
      const existingRemote = snapshot.remotes[remoteKey];
      requireVersion(operation.version);
      requireHttps(operation.manifestUrl, 'Active manifest URL');
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(operation.federationName)) {
        throw new Error(`Invalid federation name "${operation.federationName}"`);
      }
      if (operation.operation === 'register' && snapshot.remotes[remoteKey]) {
        throw new Error(`Remote "${remoteKey}" is already registered`);
      }
      if (operation.operation !== 'register') requireRemote(snapshot, remoteKey);
      snapshot.remotes[remoteKey] = {
        federationName: operation.federationName,
        active: {
          version: operation.version,
          manifestUrl: operation.manifestUrl,
        },
      };
      if ((operation.operation === 'activate' || operation.operation === 'rollback') &&
          (operation.fallbackMode ?? 'retain') === 'retain' &&
          existingRemote?.fallback) {
        snapshot.remotes[remoteKey].fallback = structuredClone(existingRemote.fallback);
      }
      const fallbackMode = operation.operation === 'activate' || operation.operation === 'rollback'
        ? operation.fallbackMode ?? 'retain'
        : operation.fallbackMode ?? 'clear';
      setFallback(snapshot, remoteKey, fallbackMode, {
        version: operation.fallbackVersion,
        manifestUrl: operation.fallbackManifestUrl,
      });
      if (operation.operation === 'register') {
        if (!operation.applicationId) {
          throw new Error('Initial Remote registration requires an applicationId');
        }
        if (!operation.label || !operation.accessPolicyId) {
          throw new Error('Initial Remote registration requires application label and access policy');
        }
        if (!operation.contributionId || !operation.slotId || !operation.exposedModule ||
            !Number.isInteger(operation.order)) {
          throw new Error('Initial Remote registration requires a complete initial contribution');
        }
        snapshot.applications[operation.applicationId] = {
          remoteKey,
          navigation: {
            label: operation.label,
            order: operation.navigationOrder ?? 100,
          },
          accessPolicyId: operation.accessPolicyId,
          contributions: [{
            id: operation.contributionId,
            slotId: operation.slotId,
            exposedModule: operation.exposedModule,
            type: 'remote-mount-v1',
            order: operation.order,
          }],
        };
      }
      break;
    }
    case 'set-fallback': {
      setFallback(snapshot, operation.remoteKey, 'select', {
        version: operation.fallbackVersion,
        manifestUrl: operation.fallbackManifestUrl,
      });
      break;
    }
    case 'clear-fallback': {
      setFallback(snapshot, operation.remoteKey, 'clear');
      break;
    }
    case 'upsert-application': {
      if (!snapshot.remotes[operation.remoteKey]) {
        throw new Error(`Unknown Remote "${operation.remoteKey}"`);
      }
      snapshot.applications[operation.applicationId] = {
        remoteKey: operation.remoteKey,
        navigation: {
          label: operation.label,
          order: operation.navigationOrder,
        },
        accessPolicyId: operation.accessPolicyId,
        contributions: snapshot.applications[operation.applicationId]?.contributions ?? [],
      };
      break;
    }
    case 'remove-application': {
      requireApplication(snapshot, operation.applicationId);
      delete snapshot.applications[operation.applicationId];
      break;
    }
    case 'upsert-contribution': {
      const application = requireApplication(snapshot, operation.applicationId);
      const contribution = {
        id: operation.contributionId,
        slotId: operation.slotId,
        exposedModule: operation.exposedModule,
        type: 'remote-mount-v1',
        order: operation.order,
      };
      const existingIndex = application.contributions.findIndex(
        (item) => item.id === operation.contributionId,
      );
      if (existingIndex >= 0) application.contributions[existingIndex] = contribution;
      else application.contributions.push(contribution);
      break;
    }
    case 'remove-contribution': {
      const application = requireApplication(snapshot, operation.applicationId);
      application.contributions = application.contributions.filter(
        (item) => item.id !== operation.contributionId,
      );
      break;
    }
    case 'move-contribution': {
      const application = requireApplication(snapshot, operation.applicationId);
      const fromIndex = application.contributions.findIndex(
        (item) => item.id === operation.contributionId,
      );
      if (fromIndex < 0) throw new Error(`Unknown contribution "${operation.contributionId}"`);
      if (!Number.isInteger(operation.position) ||
          operation.position < 0 ||
          operation.position >= application.contributions.length) {
        throw new Error(`Invalid contribution position "${operation.position}"`);
      }
      const [contribution] = application.contributions.splice(fromIndex, 1);
      application.contributions.splice(operation.position, 0, contribution);
      application.contributions.forEach((item, index) => {
        item.order = index * 100;
      });
      break;
    }
    default:
      throw new Error(`Unknown operation "${operation.operation}"`);
  }

  const result = validateRegistrySnapshot(snapshot);
  if (!result.valid) {
    throw new Error(`Registry validation failed: ${result.errors.join('; ')}`);
  }
  return snapshot;
}
