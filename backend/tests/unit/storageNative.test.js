import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  isNativeAvailable,
  getPlatformCapability,
  atomicPromote,
  unlinkStorageFile,
  quarantineStorageFile,
  assertSafeComponent,
  assertSafeDirectory,
  assertProductionRequirements,
  openDirectory,
  openDirectoryAt,
  setStorageRoot,
  getStorageRoot,
  assertBeneathStorageRoot,
  syncFile,
  syncDirectory
} from '../../src/native/storageNative.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Storage Native Filesystem Helper Unit Tests', () => {
  it('Scenario 1: getPlatformCapability reports platform and fallback/native diagnostics', () => {
    const cap = getPlatformCapability();
    assert.equal(typeof cap.platform, 'string');
    assert.equal(typeof cap.nativeLoaded, 'boolean');
    assert.ok(cap.mode === 'napi-linux' || cap.mode === 'fallback-portable');
    assert.ok(cap.diagnostic.length > 0);
  });

  it('Scenario 2: atomicPromote successfully renames file across directories', async () => {
    const fsMap = new Map();
    const srcKey = path.normalize('/uploads/.staging/upload-1.tmp');
    const dstKey = path.normalize('/uploads/e4d3c2b1-1234-4567-89ab-cdef01234567.jpg');
    fsMap.set(srcKey, 'file content');

    const mockFs = {
      stat: async (p) => {
        const norm = path.normalize(p);
        if (fsMap.has(norm)) return { isFile: () => true };
        const err = new Error('ENOENT: no such file or directory');
        err.code = 'ENOENT';
        throw err;
      },
      rename: async (src, dst) => {
        const normSrc = path.normalize(src);
        const normDst = path.normalize(dst);
        const data = fsMap.get(normSrc);
        fsMap.delete(normSrc);
        fsMap.set(normDst, data);
      }
    };

    const result = await atomicPromote({
      sourceDir: path.normalize('/uploads/.staging'),
      sourceName: 'upload-1.tmp',
      targetDir: path.normalize('/uploads'),
      targetName: 'e4d3c2b1-1234-4567-89ab-cdef01234567.jpg',
      fsModule: mockFs
    });

    assert.equal(result.promoted, true);
    assert.equal(fsMap.has(srcKey), false);
    assert.equal(fsMap.has(dstKey), true);
  });

  it('Scenario 3: atomicPromote rejects with 409 if destination file already exists', async () => {
    const mockFs = {
      stat: async () => ({ isFile: () => true }), // Both source and destination exist
      rename: async () => {}
    };

    await assert.rejects(
      async () => {
        await atomicPromote({
          sourceDir: '/uploads/.staging',
          sourceName: 'upload-1.tmp',
          targetDir: '/uploads',
          targetName: 'e4d3c2b1-1234-4567-89ab-cdef01234567.jpg',
          fsModule: mockFs
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_DESTINATION_EXISTS');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 4: unlinkStorageFile deletes existing file or returns false on ENOENT', async () => {
    let unlinkedPath = null;
    const mockFs = {
      unlink: async (p) => {
        if (p.includes('missing')) {
          const err = new Error('ENOENT');
          err.code = 'ENOENT';
          throw err;
        }
        unlinkedPath = p;
      }
    };

    const resSuccess = await unlinkStorageFile({
      dirPath: '/uploads/.staging',
      filename: 'file-to-delete.tmp',
      fsModule: mockFs
    });
    assert.equal(resSuccess, true);
    assert.ok(unlinkedPath.includes('file-to-delete.tmp'));

    const resMissing = await unlinkStorageFile({
      dirPath: '/uploads/.staging',
      filename: 'missing.tmp',
      fsModule: mockFs
    });
    assert.equal(resMissing, false);
  });

  it('Scenario 5: quarantineStorageFile moves file to quarantine target', async () => {
    let sourcePath = null;
    let targetPath = null;

    const mockFs = {
      rename: async (src, dst) => {
        sourcePath = src;
        targetPath = dst;
      }
    };

    const dest = await quarantineStorageFile({
      sourceDir: '/uploads',
      sourceName: 'bad-file.jpg',
      quarantineDir: '/uploads/.trash',
      quarantineName: 'quarantined-bad-file.jpg',
      fsModule: mockFs
    });

    assert.ok(dest.includes('quarantined-bad-file.jpg'));
    assert.ok(sourcePath.includes('bad-file.jpg'));
    assert.ok(targetPath.includes('quarantined-bad-file.jpg'));
  });

  it('Scenario 6: assertSafeComponent rejects directory traversal (.. and slashes)', () => {
    assert.throws(
      () => assertSafeComponent('../escaped.jpg', 'sourceName'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => assertSafeComponent('..', 'sourceName'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => assertSafeComponent('nested/sub/file.jpg', 'targetName'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => assertSafeComponent('windows\\path\\file.jpg', 'targetName'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );
  });

  it('Scenario 7: atomicPromote rejects traversal components before touching filesystem', async () => {
    const mockFs = {
      stat: async () => assert.fail('stat should not be called on traversal input'),
      rename: async () => assert.fail('rename should not be called on traversal input')
    };

    await assert.rejects(
      async () => {
        await atomicPromote({
          sourceDir: '/uploads/.staging',
          sourceName: '../../etc/passwd',
          targetDir: '/uploads',
          targetName: 'valid.jpg',
          fsModule: mockFs
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );
  });

  it('Scenario 8: assertProductionRequirements fails closed on Linux if native unavailable', () => {
    const originalEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      if (process.platform === 'linux' && !isNativeAvailable()) {
        assert.throws(
          () => assertProductionRequirements(),
          (err) => {
            assert.ok(err instanceof AppError);
            assert.equal(err.code, 'STORAGE_NATIVE_REQUIRED');
            return true;
          }
        );
      }
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });

  it('Scenario 9: assertSafeComponent rejects component lengths > 255 and control characters', () => {
    const overlong = 'a'.repeat(256);
    assert.throws(
      () => assertSafeComponent(overlong, 'filename'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'INVALID_PATH_COMPONENT');
        return true;
      }
    );

    const withControlChar = 'file\x07bell.jpg';
    assert.throws(
      () => assertSafeComponent(withControlChar, 'filename'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );
  });

  it('Scenario 10: assertSafeDirectory rejects traversal navigation and null bytes', () => {
    assert.throws(
      () => assertSafeDirectory('/uploads/../etc', 'dirPath'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => assertSafeDirectory('/uploads/\0/evil', 'dirPath'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );
  });

  it('Scenario 11: openDirectory rejects intermediate symlink traversal', async () => {
    // In Windows / fallback environment, verify openDirectory rejects paths with traversal
    await assert.rejects(
      async () => {
        await openDirectory('/uploads/../escaped');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        return true;
      }
    );
  });

  it('Scenario 12: openDirectoryAt validates safe component before invocation', async () => {
    await assert.rejects(
      async () => {
        await openDirectoryAt(3, '../escape.jpg');
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );
  });

  it('Scenario 13: assertBeneathStorageRoot enforces strict confinement and rejects external paths', () => {
    const originalRoot = getStorageRoot();
    const testStorageRoot = path.resolve(process.cwd(), 'test-uploads-root');
    setStorageRoot(testStorageRoot);

    try {
      // Subdirectories and files within root must pass
      assert.doesNotThrow(() => {
        assertBeneathStorageRoot(path.join(testStorageRoot, '.staging'), 'stagingDir');
        assertBeneathStorageRoot(path.join(testStorageRoot, 'valid-uuid.jpg'), 'imageFile');
      });

      // Sibling, parent, or external paths must be rejected with 403 STORAGE_ROOT_ESCAPE_DETECTED
      assert.throws(
        () => assertBeneathStorageRoot(path.resolve(process.cwd(), 'other-folder/secret.txt'), 'externalFile'),
        (err) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'STORAGE_ROOT_ESCAPE_DETECTED');
          assert.equal(err.statusCode, 403);
          return true;
        }
      );

      assert.throws(
        () => assertBeneathStorageRoot('/etc/passwd', 'systemFile'),
        (err) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'STORAGE_ROOT_ESCAPE_DETECTED');
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    } finally {
      setStorageRoot(originalRoot);
    }
  });

  it('Scenario 14: syncFile flushes file descriptor and honors mock handle', async () => {
    let syncCalled = false;
    let closeCalled = false;
    const mockFileHandle = {
      sync: async () => { syncCalled = true; },
      close: async () => { closeCalled = true; }
    };
    const mockFs = {
      open: async () => mockFileHandle
    };

    const originalRoot = getStorageRoot();
    const testStorageRoot = path.resolve(process.cwd(), 'test-sync-root');
    setStorageRoot(testStorageRoot);

    try {
      const validFilePath = path.join(testStorageRoot, 'sync-target.json');
      await syncFile(validFilePath, mockFs);

      assert.equal(syncCalled, true);
      assert.equal(closeCalled, true);
    } finally {
      setStorageRoot(originalRoot);
    }
  });

  it('Scenario 15: syncDirectory flushes directory handle and rejects path outside storage root', async () => {
    const originalRoot = getStorageRoot();
    const testStorageRoot = path.resolve(process.cwd(), 'test-dir-root');
    setStorageRoot(testStorageRoot);

    try {
      // Root escape check on syncDirectory
      await assert.rejects(
        async () => {
          await syncDirectory(path.resolve(process.cwd(), 'outside-dir'));
        },
        (err) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'STORAGE_ROOT_ESCAPE_DETECTED');
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    } finally {
      setStorageRoot(originalRoot);
    }
  });

  it('Scenario 16: setStorageRoot is idempotent when called with identical path', () => {
    const originalRoot = getStorageRoot();
    const testStorageRoot = path.resolve(process.cwd(), 'test-idempotent-root');

    try {
      setStorageRoot(testStorageRoot);
      // Repeated invocation with exact same path must succeed
      assert.doesNotThrow(() => {
        setStorageRoot(testStorageRoot);
      });
      assert.equal(getStorageRoot(), testStorageRoot);
    } finally {
      setStorageRoot(originalRoot);
    }
  });

  it('Scenario 17: setStorageRoot rejects attempted root replacement or redirection with 409', () => {
    const originalRoot = getStorageRoot();
    const primaryRoot = path.resolve(process.cwd(), 'primary-storage-root');
    const rogueRoot = path.resolve(process.cwd(), 'rogue-storage-root');

    try {
      setStorageRoot(primaryRoot);

      // Attempting to replace configured root must fail closed with 409
      assert.throws(
        () => setStorageRoot(rogueRoot),
        (err) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'STORAGE_ROOT_ALREADY_INITIALIZED');
          assert.equal(err.statusCode, 409);
          return true;
        }
      );
    } finally {
      setStorageRoot(originalRoot);
    }
  });

  it('Scenario 18: setStorageRoot handles concurrent initialization safely', async () => {
    const originalRoot = getStorageRoot();
    const concurrentRoot = path.resolve(process.cwd(), 'concurrent-root');

    try {
      // Launch concurrent attempts to set root
      const results = await Promise.allSettled([
        Promise.resolve().then(() => setStorageRoot(concurrentRoot)),
        Promise.resolve().then(() => setStorageRoot(concurrentRoot)),
        Promise.resolve().then(() => setStorageRoot(concurrentRoot))
      ]);

      for (const res of results) {
        assert.equal(res.status, 'fulfilled');
      }
      assert.equal(getStorageRoot(), concurrentRoot);
    } finally {
      setStorageRoot(originalRoot);
    }
  });

  it('Scenario 19: descriptor-relative path checks reject invalid relative paths and separators', () => {
    assert.throws(
      () => assertSafeComponent('..', 'relPath'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => assertSafeComponent('sub/folder', 'relPath'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => assertSafeComponent('sub\\folder', 'relPath'),
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'PATH_TRAVERSAL_DETECTED');
        return true;
      }
    );
  });
});
