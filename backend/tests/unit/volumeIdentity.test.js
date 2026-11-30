import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createVolumeIdentityMarker,
  verifyVolumeIdentity,
  FILESYSTEM_MAGIC
} from '../../src/utils/volumeIdentity.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Volume Identity Verification Unit Tests', () => {
  const validSecret = 'test_secret_32_characters_minimum_length!';
  const testVolumeUuid = 'e4d3c2b1-1234-5678-9abc-def012345678';
  const testStorageDir = '/var/climora/uploads';

  it('Scenario 1: createVolumeIdentityMarker creates verifiable HMAC descriptor', () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'ext4',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    assert.equal(marker.version, '1.0.0');
    assert.equal(marker.volume_uuid, testVolumeUuid);
    assert.equal(marker.filesystem_type, 'ext4');
    assert.equal(marker.mount_point, testStorageDir);
    assert.ok(marker.signature && marker.signature.length === 64, 'Signature must be 64-char hex string');
  });

  it('Scenario 2: verifyVolumeIdentity succeeds with valid signed marker', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'ext4',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    const mockFs = {
      stat: async (dir) => ({
        isDirectory: () => dir === testStorageDir
      }),
      readFile: async (file) => {
        if (file.endsWith('.volume_identity.json')) {
          return JSON.stringify(marker);
        }
        throw new Error('File not found');
      },
      statfs: async () => ({
        type: FILESYSTEM_MAGIC.EXT4
      })
    };

    const result = await verifyVolumeIdentity(testStorageDir, {
      secret: validSecret,
      expectedVolumeUuid: testVolumeUuid,
      fsModule: mockFs,
      platform: 'linux'
    });

    assert.equal(result.verified, true);
    assert.equal(result.volumeUuid, testVolumeUuid);
    assert.equal(result.filesystemType, 'ext4');
    assert.equal(result.mountPoint, testStorageDir);
  });

  it('Scenario 3: verifyVolumeIdentity fails closed on tampered HMAC signature', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'ext4',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    // Tamper with payload without updating signature
    marker.volume_uuid = 'tampered-uuid-0000-0000';

    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => JSON.stringify(marker),
      statfs: async () => ({ type: FILESYSTEM_MAGIC.EXT4 })
    };

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_VOLUME_SIGNATURE_MISMATCH');
        assert.equal(err.statusCode, 500);
        return true;
      }
    );
  });

  it('Scenario 4: verifyVolumeIdentity fails closed when marker file is missing (unmounted volume)', async () => {
    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => {
        const err = new Error('ENOENT: no such file or directory');
        err.code = 'ENOENT';
        throw err;
      }
    };

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_VOLUME_MARKER_MISSING');
        return true;
      }
    );
  });

  it('Scenario 5: verifyVolumeIdentity fails closed when storage root is missing or not a directory', async () => {
    const mockFs = {
      stat: async () => ({ isDirectory: () => false })
    };

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_ROOT_NOT_DIRECTORY');
        return true;
      }
    );
  });

  it('Scenario 6: verifyVolumeIdentity rejects unsupported filesystem type on Linux', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'nfs',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => JSON.stringify(marker),
      statfs: async () => ({
        type: 0x6969 // NFS magic
      })
    };

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_FILESYSTEM_UNSUPPORTED');
        return true;
      }
    );
  });

  it('Scenario 7: verifyVolumeIdentity fails closed on UUID mismatch against expected configuration', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: 'different-uuid-1111-2222',
      filesystemType: 'ext4',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => JSON.stringify(marker),
      statfs: async () => ({ type: FILESYSTEM_MAGIC.EXT4 })
    };

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          expectedVolumeUuid: testVolumeUuid,
          fsModule: mockFs,
          platform: 'linux'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_VOLUME_UUID_MISMATCH');
        return true;
      }
    );
  });

  it('Scenario 8: verifyVolumeIdentity detects copied marker via physical OS UUID mismatch', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'ext4',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => JSON.stringify(marker),
      statfs: async () => ({ type: FILESYSTEM_MAGIC.EXT4 })
    };

    const mockProcMounts = `/dev/sdb1 ${testStorageDir} ext4 rw,relatime 0 0\n`;

    // Actual OS device UUID differs from marker UUID
    const getOsVolumeUuid = async () => 'physical-device-uuid-9999-8888';

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux',
          mockProcMounts,
          getOsVolumeUuid
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_VOLUME_COPIED_MARKER_DETECTED');
        return true;
      }
    );
  });

  it('Scenario 9: verifyVolumeIdentity rejects when storage directory is on host root filesystem', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'ext4',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => JSON.stringify(marker),
      statfs: async () => ({ type: FILESYSTEM_MAGIC.EXT4 })
    };

    const mockProcMounts = '/dev/sda1 / ext4 rw,relatime 0 0\n';

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux',
          mockProcMounts
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_MOUNT_ON_ROOT_FILESYSTEM');
        return true;
      }
    );
  });

  it('Scenario 10: verifyVolumeIdentity rejects read-only volume mounts', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'ext4',
      mountPoint: testStorageDir,
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => JSON.stringify(marker),
      statfs: async () => ({ type: FILESYSTEM_MAGIC.EXT4 })
    };

    const mockProcMounts = `/dev/sdb1 ${testStorageDir} ext4 ro,relatime 0 0\n`;

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux',
          mockProcMounts
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_VOLUME_READONLY');
        return true;
      }
    );
  });

  it('Scenario 11: verifyVolumeIdentity rejects path when mount point does not match marker mount point', async () => {
    const marker = createVolumeIdentityMarker({
      volumeUuid: testVolumeUuid,
      filesystemType: 'ext4',
      mountPoint: '/var/climora/other-mount',
      secret: validSecret,
      createdAt: '2026-11-08T12:00:00Z'
    });

    const mockFs = {
      stat: async () => ({ isDirectory: () => true }),
      readFile: async () => JSON.stringify(marker),
      statfs: async () => ({ type: FILESYSTEM_MAGIC.EXT4 })
    };

    await assert.rejects(
      async () => {
        await verifyVolumeIdentity(testStorageDir, {
          secret: validSecret,
          fsModule: mockFs,
          platform: 'linux'
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_MOUNT_POINT_MISMATCH');
        return true;
      }
    );
  });
});

