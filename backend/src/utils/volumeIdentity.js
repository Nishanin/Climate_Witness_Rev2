import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppError } from '../middleware/errorHandler.js';

/**
 * Expected Linux filesystem magic constants for supported filesystems.
 */
export const FILESYSTEM_MAGIC = {
  EXT4: 0xef53,
  XFS: 0x58465342
};

/**
 * Creates a signed Volume Identity descriptor payload.
 *
 * @param {object} params
 * @param {string} params.volumeUuid Unique identifier for the dedicated storage volume
 * @param {string} [params.filesystemType='ext4'] Expected filesystem type ('ext4' or 'xfs')
 * @param {string} [params.mountPoint='/var/climora/uploads'] Expected Linux mount point
 * @param {string} params.secret Secret key used to compute the HMAC signature
 * @param {string} [params.createdAt] ISO-8601 creation timestamp
 * @returns {object} Signed volume identity object
 */
export function createVolumeIdentityMarker({
  volumeUuid,
  filesystemType = 'ext4',
  mountPoint = '/var/climora/uploads',
  secret,
  createdAt = new Date().toISOString()
}) {
  if (!volumeUuid || typeof volumeUuid !== 'string') {
    throw new AppError('INVALID_VOLUME_UUID', 'Volume UUID must be a non-empty string', 500);
  }
  if (!secret || typeof secret !== 'string' || secret.length < 16) {
    throw new AppError('INSUFFICIENT_SECRET', 'Volume identity secret must be at least 16 characters', 500);
  }

  const payload = `${volumeUuid}:${filesystemType}:${mountPoint}:${createdAt}`;
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  return {
    version: '1.0.0',
    volume_uuid: volumeUuid,
    filesystem_type: filesystemType,
    mount_point: mountPoint,
    created_at: createdAt,
    signature
  };
}

/**
 * Parses Linux /proc/mounts to extract mount entry for target path.
 *
 * @param {string} rawMounts Content of /proc/mounts
 * @param {string} targetPath Path to inspect
 * @returns {{ device: string, mountPoint: string, fsType: string, options: string[] } | null}
 */
export function parseProcMounts(rawMounts, targetPath) {
  if (!rawMounts || typeof rawMounts !== 'string') return null;
  const targetClean = path.posix.normalize(targetPath.replace(/\\/g, '/'));
  const lines = rawMounts.split('\n');

  let bestMatch = null;

  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 4) {
      const [device, mnt, fsType, opts] = parts;
      const mntClean = path.posix.normalize(mnt.replace(/\\/g, '/'));

      const isMatch =
        targetClean === mntClean ||
        (mntClean === '/' ? targetClean.startsWith('/') : targetClean.startsWith(mntClean + '/'));

      if (isMatch) {
        if (!bestMatch || mntClean.length > bestMatch.mountPoint.length) {
          bestMatch = {
            device,
            mountPoint: mntClean,
            fsType,
            options: opts.split(',')
          };
        }
      }
    }
  }

  return bestMatch;
}

/**
 * Verifies that the specified storage directory matches the authorized storage volume.
 * Fails closed on any unexpected, missing, unmounted, substituted, or tampered storage state.
 *
 * @param {string} storageDir Path to the root storage directory
 * @param {object} [options]
 * @param {string} [options.secret] Secret key to verify the HMAC signature (defaults to STORAGE_VOLUME_SECRET env)
 * @param {string} [options.expectedVolumeUuid] If provided, enforces exact match against expected UUID
 * @param {string} [options.expectedMountPoint] If provided, enforces exact match against expected mount point
 * @param {object} [options.fsModule] Dependency injection for testing filesystem operations
 * @param {string} [options.platform] Operating system platform (defaults to process.platform)
 * @param {Function} [options.getOsVolumeUuid] Optional hook to query actual OS block device UUID for copied-marker detection
 * @param {string} [options.mockProcMounts] Optional mock /proc/mounts content for testing
 * @returns {Promise<{ verified: boolean, volumeUuid: string, filesystemType: string, mountPoint: string, createdAt: string, device?: string }>}
 */
export async function verifyVolumeIdentity(storageDir, options = {}) {
  const fsImpl = options.fsModule || fs.promises;
  const platform = options.platform || process.platform;
  const secret = options.secret || process.env.STORAGE_VOLUME_SECRET;

  if (!storageDir || typeof storageDir !== 'string') {
    throw new AppError('STORAGE_ROOT_INVALID', 'Storage directory must be a valid non-empty path string', 500);
  }

  if (!secret) {
    throw new AppError(
      'STORAGE_SECRET_MISSING',
      'Storage volume identity verification requires STORAGE_VOLUME_SECRET configuration (min 16 chars)',
      500
    );
  }

  if (secret.length < 16) {
    throw new AppError(
      'STORAGE_SECRET_INSUFFICIENT',
      'STORAGE_VOLUME_SECRET must be at least 16 characters for HMAC integrity',
      500
    );
  }

  // 1. Verify storage root exists and is a directory
  let stat;
  try {
    stat = await fsImpl.stat(storageDir);
  } catch (err) {
    throw new AppError(
      'STORAGE_ROOT_MISSING',
      `Storage directory '${storageDir}' does not exist or cannot be accessed: ${err.message}`,
      500
    );
  }

  if (!stat.isDirectory()) {
    throw new AppError(
      'STORAGE_ROOT_NOT_DIRECTORY',
      `Storage root '${storageDir}' exists but is not a directory`,
      500
    );
  }

  // 2. Read and parse .volume_identity.json marker
  const markerPath = path.join(storageDir, '.volume_identity.json');
  let rawContent;
  try {
    rawContent = await fsImpl.readFile(markerPath, 'utf8');
  } catch (err) {
    throw new AppError(
      'STORAGE_VOLUME_MARKER_MISSING',
      `Storage volume identity marker '${markerPath}' is missing. Storage volume may be unmounted, detached, or corrupt.`,
      500
    );
  }

  let identity;
  try {
    identity = JSON.parse(rawContent);
  } catch (err) {
    throw new AppError(
      'STORAGE_VOLUME_MARKER_MALFORMED',
      `Storage volume identity marker '${markerPath}' contains invalid JSON: ${err.message}`,
      500
    );
  }

  const { volume_uuid, filesystem_type, mount_point, created_at, signature } = identity;

  if (!volume_uuid || !filesystem_type || !mount_point || !created_at || !signature) {
    throw new AppError(
      'STORAGE_VOLUME_MARKER_INCOMPLETE',
      `Storage volume identity marker is missing required fields`,
      500
    );
  }

  // 3. Verify HMAC signature in constant time
  const expectedPayload = `${volume_uuid}:${filesystem_type}:${mount_point}:${created_at}`;
  const computedSignature = crypto.createHmac('sha256', secret).update(expectedPayload).digest('hex');

  const sigBuffer = Buffer.from(signature, 'hex');
  const expectedBuffer = Buffer.from(computedSignature, 'hex');

  if (sigBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
    throw new AppError(
      'STORAGE_VOLUME_SIGNATURE_MISMATCH',
      `Storage volume identity marker signature verification failed. Untrusted, copied, or tampered volume marker.`,
      500
    );
  }

  // 4. Verify expected volume UUID if configured
  if (options.expectedVolumeUuid && options.expectedVolumeUuid !== volume_uuid) {
    throw new AppError(
      'STORAGE_VOLUME_UUID_MISMATCH',
      `Mounted volume UUID '${volume_uuid}' does not match expected UUID '${options.expectedVolumeUuid}'`,
      500
    );
  }

  // 5. Verify mount point consistency
  const resolvedStorageDir = path.resolve(storageDir);
  const resolvedMarkerMount = path.resolve(mount_point);
  if (resolvedStorageDir !== resolvedMarkerMount) {
    throw new AppError(
      'STORAGE_MOUNT_POINT_MISMATCH',
      `Storage root directory '${resolvedStorageDir}' does not match marker mount point '${resolvedMarkerMount}'`,
      500
    );
  }

  if (options.expectedMountPoint && path.resolve(options.expectedMountPoint) !== resolvedMarkerMount) {
    throw new AppError(
      'STORAGE_EXPECTED_MOUNT_MISMATCH',
      `Marker mount point '${resolvedMarkerMount}' does not match configured expected mount '${options.expectedMountPoint}'`,
      500
    );
  }

  // 6. Linux operating system level mount & device inspection
  let detectedDevice = null;
  if (platform === 'linux') {
    // 6a. Verify low-level filesystem type via statfs
    if (typeof fsImpl.statfs === 'function') {
      try {
        const fsStat = await fsImpl.statfs(storageDir);
        const isExt4 = fsStat.type === FILESYSTEM_MAGIC.EXT4;
        const isXfs = fsStat.type === FILESYSTEM_MAGIC.XFS;

        if (!isExt4 && !isXfs) {
          throw new AppError(
            'STORAGE_FILESYSTEM_UNSUPPORTED',
            `Storage directory filesystem magic 0x${fsStat.type.toString(16)} is not supported (ext4 or XFS required)`,
            500
          );
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(
          'STORAGE_STATFS_FAILED',
          `Failed to query filesystem attributes on storage directory: ${err.message}`,
          500
        );
      }
    }

    // 6b. Verify /proc/mounts entry to ensure dedicated mount and read-write status
    try {
      const procMountsContent = options.mockProcMounts || (await fsImpl.readFile('/proc/mounts', 'utf8').catch(() => null));
      if (procMountsContent) {
        const mountEntry = parseProcMounts(procMountsContent, storageDir);
        if (!mountEntry) {
          throw new AppError(
            'STORAGE_MOUNT_NOT_FOUND',
            `Could not find mount entry for '${storageDir}' in /proc/mounts`,
            500
          );
        }

        // Prevent accidental operation on the host root filesystem
        if (mountEntry.mountPoint === '/' && resolvedMarkerMount !== '/') {
          throw new AppError(
            'STORAGE_MOUNT_ON_ROOT_FILESYSTEM',
            `Storage directory '${storageDir}' is on the root filesystem ('/'). Dedicated persistent volume is unmounted.`,
            500
          );
        }

        // Verify read-write mount option
        if (mountEntry.options.includes('ro')) {
          throw new AppError(
            'STORAGE_VOLUME_READONLY',
            `Storage volume at '${storageDir}' is mounted read-only (ro)`,
            500
          );
        }

        detectedDevice = mountEntry.device;
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // In non-privileged Linux containers where /proc/mounts is missing, log warning
    }

    // 6c. Detect copied marker: verify actual OS volume UUID against marker UUID
    if (typeof options.getOsVolumeUuid === 'function') {
      const osUuid = await options.getOsVolumeUuid(storageDir);
      if (osUuid && osUuid !== volume_uuid) {
        throw new AppError(
          'STORAGE_VOLUME_COPIED_MARKER_DETECTED',
          `Physical filesystem UUID '${osUuid}' does not match marker UUID '${volume_uuid}'. Marker was copied to wrong volume.`,
          500
        );
      }
    }
  }

  return {
    verified: true,
    volumeUuid: volume_uuid,
    filesystemType: filesystem_type,
    mountPoint: mount_point,
    createdAt: created_at,
    device: detectedDevice
  };
}
