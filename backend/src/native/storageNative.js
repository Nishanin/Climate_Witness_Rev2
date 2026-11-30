import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { AppError } from '../middleware/errorHandler.js';

const require = createRequire(import.meta.url);

let nativeBinding = null;
let nativeLoadError = null;
let storageRootDir = null;
let storageRootFd = -1;

/**
 * Establishes the trusted storage-root directory descriptor from validated configuration.
 *
 * @param {string} rootPath Absolute directory path
 * @returns {number|null} Native root descriptor or null in fallback
 */
export function setStorageRoot(rootPath) {
  if (rootPath === null) {
    storageRootDir = null;
    storageRootFd = -1;
    return null;
  }
  if (!rootPath || typeof rootPath !== 'string') {
    throw new AppError('INVALID_STORAGE_ROOT', 'Storage root must be a non-empty string', 500);
  }
  const resolved = path.resolve(rootPath);

  // Immutability: prevent silent redirection or replacement once established
  if (storageRootDir !== null) {
    if (storageRootDir === resolved) {
      return storageRootFd;
    }
    throw new AppError(
      'STORAGE_ROOT_ALREADY_INITIALIZED',
      `Storage root is already initialized to '${storageRootDir}' and cannot be replaced with '${resolved}'`,
      409
    );
  }

  storageRootDir = resolved;

  if (isNativeAvailable()) {
    try {
      storageRootFd = nativeBinding.init_storage_root(resolved);
      return storageRootFd;
    } catch (err) {
      throw new AppError('STORAGE_ROOT_INIT_FAILED', `Failed to initialize native storage root '${resolved}': ${err.message}`, 500);
    }
  }
  return null;
}

/**
 * Returns the currently established trusted storage root directory path.
 *
 * @returns {string|null}
 */
export function getStorageRoot() {
  return storageRootDir;
}

/**
 * Validates that a path is strictly confined beneath the trusted storage root.
 *
 * @param {string} targetPath Path to validate
 * @param {string} label Field label for diagnostics
 */
export function assertBeneathStorageRoot(targetPath, label = 'path') {
  if (!targetPath || typeof targetPath !== 'string') {
    throw new AppError('INVALID_PATH', `${label} must be a non-empty string`, 400);
  }
  if (!storageRootDir) {
    return; // Root not established yet
  }
  const resolved = path.resolve(targetPath);
  const isExactRoot = resolved === storageRootDir;
  const isSubdirectory = resolved.startsWith(storageRootDir + path.sep);
  if (!isExactRoot && !isSubdirectory) {
    throw new AppError(
      'STORAGE_ROOT_ESCAPE_DETECTED',
      `${label} '${targetPath}' is outside the configured storage root '${storageRootDir}'`,
      403
    );
  }
}

/**
 * Flushes a file to disk synchronously using fsync.
 *
 * @param {string} filePath
 * @param {object} [fsModule]
 */
export async function syncFile(filePath, fsModule = null) {
  assertSafeDirectory(path.dirname(filePath), 'filePath.dir');
  assertSafeComponent(path.basename(filePath), 'filePath.basename');
  assertBeneathStorageRoot(filePath, 'filePath');

  if (isNativeAvailable() && !fsModule) {
    let fd = null;
    try {
      fd = await fs.promises.open(filePath, 'r+');
      await fd.sync();
    } catch (err) {
      if (err.code !== 'EPERM' && err.code !== 'EACCES') throw err;
    } finally {
      if (fd) await fd.close().catch(() => {});
    }
    return;
  }

  const fsImpl = fsModule || fs.promises;
  let handle = null;
  try {
    try {
      handle = await fsImpl.open(filePath, 'r+');
    } catch {
      handle = await fsImpl.open(filePath, 'r');
    }
    if (typeof handle.sync === 'function') {
      await handle.sync();
    }
  } catch (err) {
    if (err.code !== 'EPERM' && err.code !== 'EINVAL') {
      throw err;
    }
  } finally {
    if (handle && typeof handle.close === 'function') {
      await handle.close().catch(() => {});
    }
  }
}

/**
 * Flushes a directory entry to disk synchronously using fsync.
 *
 * @param {string} dirPath
 * @param {object} [fsModule]
 */
export async function syncDirectory(dirPath, fsModule = null) {
  assertSafeDirectory(dirPath, 'dirPath');
  assertBeneathStorageRoot(dirPath, 'dirPath');

  if (isNativeAvailable() && !fsModule) {
    let dirFd = null;
    try {
      dirFd = nativeBinding.open_dir(dirPath);
      nativeBinding.fsync_fd(dirFd);
    } finally {
      if (dirFd !== null && dirFd >= 0) {
        try { nativeBinding.close_fd(dirFd); } catch {}
      }
    }
    return;
  }

  // On Windows, directory descriptors cannot be opened with open() or fsynced in user-space
  if (process.platform === 'win32' && !fsModule) {
    return;
  }

  const fsImpl = fsModule || fs.promises;
  let handle = null;
  try {
    handle = await fsImpl.open(dirPath, 'r');
    if (typeof handle.sync === 'function') {
      await handle.sync();
    }
  } catch (err) {
    if (err.code !== 'EISDIR' && err.code !== 'EPERM' && err.code !== 'EBADF') {
      throw err;
    }
  } finally {
    if (handle && typeof handle.close === 'function') {
      await handle.close().catch(() => {});
    }
  }
}


// Attempt loading compiled N-API binary on Linux
if (process.platform === 'linux') {
  const possiblePaths = [
    '../../native/climora-napi-storage/build/Release/climora_napi_storage.node',
    '../../native/climora-napi-storage/build/Debug/climora_napi_storage.node',
    '../build/Release/climora_napi_storage.node'
  ];

  for (const relPath of possiblePaths) {
    try {
      const fullPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), relPath);
      nativeBinding = require(fullPath);
      break;
    } catch (err) {
      nativeLoadError = err;
    }
  }
}

/**
 * Validates that a filename is a strict single relative path component without traversal.
 *
 * @param {string} name
 * @param {string} label
 */
export function assertSafeComponent(name, label = 'filename') {
  if (!name || typeof name !== 'string') {
    throw new AppError('INVALID_PATH_COMPONENT', `${label} must be a non-empty string`, 400);
  }
  if (name.length > 255) {
    throw new AppError('INVALID_PATH_COMPONENT', `${label} exceeds maximum allowed length of 255 characters`, 400);
  }
  if (name.includes('\0') || name.includes('/') || name.includes('\\')) {
    throw new AppError('PATH_TRAVERSAL_DETECTED', `${label} contains illegal path separators or null bytes`, 400);
  }
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    if (code < 32 || code === 127) {
      throw new AppError('PATH_TRAVERSAL_DETECTED', `${label} contains illegal control characters`, 400);
    }
  }
  if (name === '.' || name === '..' || name.startsWith('../') || name.startsWith('..\\')) {
    throw new AppError('PATH_TRAVERSAL_DETECTED', `${label} contains directory traversal navigation ('..' or '.')`, 400);
  }
}

/**
 * Validates that a directory path string is structurally safe.
 *
 * @param {string} dirPath
 * @param {string} label
 */
export function assertSafeDirectory(dirPath, label = 'directory') {
  if (!dirPath || typeof dirPath !== 'string') {
    throw new AppError('INVALID_DIRECTORY_PATH', `${label} must be a non-empty string`, 400);
  }
  if (dirPath.includes('\0')) {
    throw new AppError('PATH_TRAVERSAL_DETECTED', `${label} contains null bytes`, 400);
  }
  if (dirPath.includes('..')) {
    throw new AppError('PATH_TRAVERSAL_DETECTED', `${label} contains directory traversal navigation ('..')`, 400);
  }
}

/**
 * Enforces production startup policy: on Linux in production, native helper is mandatory.
 */
export function assertProductionRequirements() {
  if (process.env.NODE_ENV === 'production' && process.platform === 'linux') {
    if (!isNativeAvailable()) {
      throw new AppError(
        'STORAGE_NATIVE_REQUIRED',
        'Native Linux N-API storage helper (climora-napi-storage) is required in production on Linux. Native descriptor atomicity unavailable.',
        500
      );
    }
  }
}

/**
 * Returns whether native Linux descriptor-relative N-API module is active.
 *
 * @returns {boolean}
 */
export function isNativeAvailable() {
  return nativeBinding !== null;
}

/**
 * Returns current platform capability descriptor.
 * Explicitly marks non-Linux or unbuilt setups as fallback.
 *
 * @returns {object}
 */
export function getPlatformCapability() {
  return {
    platform: process.platform,
    nativeLoaded: isNativeAvailable(),
    mode: isNativeAvailable() ? 'napi-linux' : 'fallback-portable',
    diagnostic: isNativeAvailable()
      ? 'Native Linux N-API descriptor atomicity active'
      : `Descriptor-level atomicity is PENDING LINUX VALIDATION (${process.platform}; native module not bound: ${nativeLoadError ? nativeLoadError.message : 'non-linux host'})`
  };
}

/**
 * Opens a directory descriptor with O_NOFOLLOW | O_DIRECTORY | O_CLOEXEC.
 * In native Linux mode, performs component-by-component traversal anchored to root descriptor with O_NOFOLLOW.
 * In fallback mode, iteratively verifies using lstat that no intermediate or terminal path component is a symlink.
 *
 * @param {string} dirPath
 * @returns {Promise<number | fs.promises.FileHandle>}
 */
export async function openDirectory(dirPath) {
  assertSafeDirectory(dirPath, 'dirPath');
  assertBeneathStorageRoot(dirPath, 'dirPath');

  if (isNativeAvailable()) {
    try {
      return nativeBinding.open_dir(dirPath);
    } catch (err) {
      throw new AppError('STORAGE_OPENDIR_FAILED', `Failed to open directory '${dirPath}': ${err.message}`, 500);
    }
  }

  // Portable fallback: component-by-component symlink check
  try {
    const resolvedPath = path.resolve(dirPath);
    const parts = resolvedPath.split(path.sep).filter(Boolean);
    let current = resolvedPath.startsWith(path.sep) ? path.sep : '';

    for (const part of parts) {
      current = path.join(current, part);
      try {
        const st = await fs.promises.lstat(current);
        if (st.isSymbolicLink()) {
          throw new AppError('SYMLINK_TRAVERSAL_DETECTED', `Symlink detected at '${current}'. Symlink traversal forbidden.`, 400);
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        // Non-existent components will fail open() below
        break;
      }
    }

    return await fs.promises.open(dirPath, 'r');
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('STORAGE_OPENDIR_FAILED', `Failed to open directory '${dirPath}': ${err.message}`, 500);
  }
}

/**
 * Opens a child directory descriptor relative to an open parent descriptor.
 *
 * @param {number | fs.promises.FileHandle} parentHandle
 * @param {string} componentName
 * @returns {Promise<number | fs.promises.FileHandle>}
 */
export async function openDirectoryAt(parentHandle, componentName) {
  assertSafeComponent(componentName, 'componentName');

  if (isNativeAvailable() && typeof parentHandle === 'number') {
    try {
      return nativeBinding.open_dir_at(parentHandle, componentName);
    } catch (err) {
      throw new AppError('STORAGE_OPENDIR_FAILED', `Native open_dir_at failed for component '${componentName}': ${err.message}`, 500);
    }
  }

  // Fallback requires path resolution
  throw new AppError('UNSUPPORTED_OPERATION', 'openDirectoryAt requires native descriptor support', 500);
}

/**
 * Closes an open descriptor or FileHandle.
 *
 * @param {number | fs.promises.FileHandle} handle
 * @returns {Promise<void>}
 */
export async function closeDescriptor(handle) {
  if (isNativeAvailable() && typeof handle === 'number') {
    try {
      nativeBinding.close_fd(handle);
    } catch {
      // Best-effort close
    }
    return;
  }

  if (handle && typeof handle.close === 'function') {
    try {
      await handle.close();
    } catch {
      // Best-effort close
    }
  }
}

/**
 * Atomically promotes a file from staging directory to destination uploads directory.
 * On Linux with native module, uses openat + renameat2(RENAME_NOREPLACE) + fsync.
 * On portable fallback, uses atomic rename with destination collision check.
 *
 * @param {object} params
 * @param {string} params.sourceDir
 * @param {string} params.sourceName
 * @param {string} params.targetDir
 * @param {string} params.targetName
 * @param {object} [params.fsModule] Dependency injection for testing
 * @returns {Promise<{ promoted: boolean, sourcePath: string, targetPath: string, mode: string }>}
 */
export async function atomicPromote({
  sourceDir,
  sourceName,
  targetDir,
  targetName,
  fsModule = null
}) {
  assertSafeDirectory(sourceDir, 'sourceDir');
  assertBeneathStorageRoot(sourceDir, 'sourceDir');
  assertSafeComponent(sourceName, 'sourceName');
  assertSafeDirectory(targetDir, 'targetDir');
  assertBeneathStorageRoot(targetDir, 'targetDir');
  assertSafeComponent(targetName, 'targetName');

  const fsImpl = fsModule || fs.promises;
  const sourcePath = path.join(sourceDir, sourceName);
  const targetPath = path.join(targetDir, targetName);

  if (isNativeAvailable() && !fsModule) {
    let srcFd = null;
    let dstFd = null;
    try {
      srcFd = nativeBinding.open_dir(sourceDir);
      dstFd = nativeBinding.open_dir(targetDir);

      nativeBinding.rename_noreplace(srcFd, sourceName, dstFd, targetName);
      nativeBinding.fsync_fd(dstFd);

      return {
        promoted: true,
        sourcePath,
        targetPath,
        mode: 'napi-linux'
      };
    } catch (err) {
      throw new AppError(
        'STORAGE_PROMOTION_FAILED',
        `Native promotion failed from '${sourcePath}' to '${targetPath}': ${err.message}`,
        500
      );
    } finally {
      if (srcFd !== null) {
        try { nativeBinding.close_fd(srcFd); } catch {}
      }
      if (dstFd !== null) {
        try { nativeBinding.close_fd(dstFd); } catch {}
      }
    }
  }

  // Portable fallback path (used in development, testing, and Windows/macOS)
  try {
    // 1. Verify source exists and is a regular file
    const srcStat = await fsImpl.stat(sourcePath);
    if (!srcStat.isFile()) {
      throw new AppError('STORAGE_SOURCE_INVALID', `Source '${sourcePath}' is not a regular file`, 500);
    }

    // 2. Enforce NO_REPLACE invariant: fail if destination already exists
    try {
      await fsImpl.stat(targetPath);
      throw new AppError(
        'STORAGE_DESTINATION_EXISTS',
        `Destination file '${targetPath}' already exists. Overwrite prohibited.`,
        409
      );
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Target does not exist, which is expected
    }

    // 3. Atomically rename file across same filesystem
    await fsImpl.rename(sourcePath, targetPath);

    return {
      promoted: true,
      sourcePath,
      targetPath,
      mode: 'fallback-portable'
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      'STORAGE_PROMOTION_FAILED',
      `Portable promotion failed from '${sourcePath}' to '${targetPath}': ${err.message}`,
      500
    );
  }
}

/**
 * Unlinks a file from storage.
 *
 * @param {object} params
 * @param {string} params.dirPath
 * @param {string} params.filename
 * @param {object} [params.fsModule]
 * @returns {Promise<boolean>}
 */
export async function unlinkStorageFile({ dirPath, filename, fsModule = null }) {
  assertSafeDirectory(dirPath, 'dirPath');
  assertBeneathStorageRoot(dirPath, 'dirPath');
  assertSafeComponent(filename, 'filename');

  const fsImpl = fsModule || fs.promises;
  const fullPath = path.join(dirPath, filename);

  if (isNativeAvailable() && !fsModule) {
    let dirFd = null;
    try {
      dirFd = nativeBinding.open_dir(dirPath);
      nativeBinding.unlink_at(dirFd, filename);
      return true;
    } catch (err) {
      throw new AppError('STORAGE_UNLINK_FAILED', `Native unlink failed for '${fullPath}': ${err.message}`, 500);
    } finally {
      if (dirFd !== null) {
        try { nativeBinding.close_fd(dirFd); } catch {}
      }
    }
  }

  try {
    await fsImpl.unlink(fullPath);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') {
      return false; // Already unlinked
    }
    throw new AppError('STORAGE_UNLINK_FAILED', `Unlink failed for '${fullPath}': ${err.message}`, 500);
  }
}

/**
 * Quarantines an unreferenced or rejected file to target directory (.trash or .orphans).
 *
 * @param {object} params
 * @param {string} params.sourceDir
 * @param {string} params.sourceName
 * @param {string} params.quarantineDir
 * @param {string} params.quarantineName
 * @param {object} [params.fsModule]
 * @returns {Promise<string>} Destination path
 */
export async function quarantineStorageFile({
  sourceDir,
  sourceName,
  quarantineDir,
  quarantineName,
  fsModule = null
}) {
  assertSafeDirectory(sourceDir, 'sourceDir');
  assertBeneathStorageRoot(sourceDir, 'sourceDir');
  assertSafeComponent(sourceName, 'sourceName');
  assertSafeDirectory(quarantineDir, 'quarantineDir');
  assertBeneathStorageRoot(quarantineDir, 'quarantineDir');
  assertSafeComponent(quarantineName, 'quarantineName');

  const fsImpl = fsModule || fs.promises;
  const src = path.join(sourceDir, sourceName);
  const dst = path.join(quarantineDir, quarantineName);

  try {
    await fsImpl.rename(src, dst);
    return dst;
  } catch (err) {
    throw new AppError(
      'STORAGE_QUARANTINE_FAILED',
      `Failed to move file to quarantine '${dst}': ${err.message}`,
      500
    );
  }
}
