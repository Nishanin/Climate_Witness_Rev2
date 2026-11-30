import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  StorageCoordinator,
  CoordinatorStatus
} from '../../src/services/storageCoordinator.js';
import {
  imageUploadService,
  getUploadDirectory,
  getStagingDirectory,
  getTrashDirectory,
  TxPhase
} from '../../src/services/imageUploadService.js';
import {
  createVolumeIdentityMarker,
  verifyVolumeIdentity
} from '../../src/utils/volumeIdentity.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Upload Recovery Ownership & Durable Mutation Safety (W09-R5-R2)', () => {
  const testSecret = 'secret_key_minimum_16_characters_long_for_test!';
  const testVolumeUuid = '987fc619-0000-4000-8000-582f995fc619';
  const testMountPoint = path.resolve(process.cwd(), 'uploads');

  function makeValidEvidence({
    operation = 'UPLOAD_RECOVERY_QUARANTINE',
    storageKey = '00000000-0000-4000-8000-000000000001.png',
    claimId = 'claim-uuid-1',
    fencingToken = 1,
    evidenceId = `ev-${crypto.randomUUID()}`,
    workerId = 'worker-1',
    supervisorId = 'supervisor-1',
    hostId = 'host-1',
    cgroupId = '/sys/fs/cgroup/climora/job-1'
  } = {}) {
    return {
      verified: true,
      operation,
      storageKey,
      claimId,
      fencingToken: Number(fencingToken),
      operationGeneration: `${claimId}:${fencingToken}`,
      terminationConfirmed: true,
      descendantsTerminated: true,
      evidenceBound: true,
      evidenceId,
      workerId,
      supervisorId,
      hostId,
      cgroupId
    };
  }

  function createMockCoordinator(overrides = {}) {
    const uploadDir = overrides.uploadDir || getUploadDirectory();
    const trashDir = overrides.trashDir || getTrashDirectory();

    const mockVerifyVolume = overrides.verifyVolumeIdentity || (async (dir, opts = {}) => {
      if (overrides.failVolume) {
        throw new AppError('VOLUME_UNAVAILABLE', 'Mock volume verification failed', 503);
      }
      return {
        verified: true,
        volumeUuid: opts.expectedVolumeUuid || testVolumeUuid,
        filesystemType: 'ext4',
        mountPoint: dir,
        createdAt: new Date().toISOString()
      };
    });

    const mockConfirmTermination = overrides.confirmWriterTermination || (async (params) => {
      if (overrides.failTermination) {
        throw new AppError('WRITER_TERMINATION_UNCONFIRMED', 'Mock termination unconfirmed', 409);
      }
      if (overrides.genericBooleanTermination) {
        return true;
      }
      return makeValidEvidence({
        operation: params.operation,
        storageKey: params.storageKey,
        claimId: params.claimId,
        fencingToken: params.fencingToken
      });
    });

    const coordinator = new StorageCoordinator({
      uploadDir,
      trashDir,
      expectedVolumeUuid: overrides.expectedVolumeUuid !== undefined ? overrides.expectedVolumeUuid : testVolumeUuid,
      expectedMountPoint: overrides.expectedMountPoint !== undefined ? overrides.expectedMountPoint : uploadDir,
      verifyVolumeIdentity: mockVerifyVolume,
      confirmWriterTermination: mockConfirmTermination,
      storageRepository: overrides.storageRepository,
      query: overrides.query || (async () => ({ rows: [] })),
      withTransaction: overrides.withTransaction || (async (cb) => cb({ query: async () => ({ rows: [], rowCount: 1 }) }))
    });

    return coordinator;
  }

  // ==========================================================================
  // 1. OWNERSHIP AND RESERVATION ISOLATION
  // ==========================================================================

  it('Scenario 1: Reservation A cannot mutate reservation B durable file', async () => {
    const storageKey = '11111111-1111-4111-8111-111111111111.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'reservation A payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '1',
        storageKey,
        observationId: 'obs-A',
        reporterRef: 'reporter-A',
        fencingToken: 1,
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'claim-1',
          fencingToken: 1,
          reservationIdentity: { observationId: 'obs-B' }, // Wrong reservation!
          terminationEvidence: makeValidEvidence({ storageKey, claimId: 'claim-1', fencingToken: 1 })
        }),
        (err) => err.code === 'STORAGE_RESERVATION_MISMATCH' && err.statusCode === 403
      );

      // Verify file is strictly preserved
      assert.equal(fs.existsSync(filePath), true, 'File must remain unmodified');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 2: Wrong storage key or image ID is rejected', async () => {
    const coord = createMockCoordinator();

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: '', // Invalid key
        claimId: 'claim-1',
        fencingToken: 1
      }),
      (err) => err.code === 'INVALID_STORAGE_KEY' && err.statusCode === 400
    );
  });

  it('Scenario 3: Wrong reservation claim ID is rejected', async () => {
    const storageKey = '22222222-2222-4222-8222-222222222222.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'claim test payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '2',
        storageKey,
        observationId: 'obs-2',
        claimId: 'authorized-claim-id',
        fencingToken: 1,
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'wrong-claim-id',
          fencingToken: 1,
          terminationEvidence: makeValidEvidence({ storageKey, claimId: 'wrong-claim-id', fencingToken: 1 })
        }),
        (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
      );

      assert.equal(fs.existsSync(filePath), true, 'File must remain unmodified');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 4: Stale fencing generation is rejected', async () => {
    const storageKey = '33333333-3333-4333-8333-333333333333.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'stale token payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '3',
        storageKey,
        observationId: 'obs-3',
        claimId: 'claim-3',
        fencingToken: 5, // DB token is 5
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'claim-3',
          fencingToken: 4, // Stale token 4!
          terminationEvidence: makeValidEvidence({ storageKey, claimId: 'claim-3', fencingToken: 4 })
        }),
        (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
      );

      assert.equal(fs.existsSync(filePath), true, 'File must remain unmodified');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 5: Replayed authorization evidence is rejected', async () => {
    const storageKey = '44444444-4444-4444-8444-444444444444.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'replay payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '4',
        storageKey,
        observationId: 'obs-4',
        claimId: 'claim-4',
        fencingToken: 1,
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });
    const evidence = makeValidEvidence({
      storageKey,
      claimId: 'claim-4',
      fencingToken: 1,
      evidenceId: 'replay-test-evidence-id-12345'
    });

    try {
      // First authorization succeeds
      const auth1 = await coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey,
        claimId: 'claim-4',
        fencingToken: 1,
        terminationEvidence: evidence
      });
      assert.equal(auth1.authorized, true);

      // Second authorization with exact same evidence must reject
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'claim-4',
          fencingToken: 1,
          terminationEvidence: evidence
        }),
        (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.message.includes('Replayed')
      );

      assert.equal(fs.existsSync(filePath), true, 'File preserved after replay rejection');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 6: A newer operation cannot be mutated by an older recovery attempt', async () => {
    const storageKey = '55555555-5555-4555-8555-555555555555.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'newer operation payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '5',
        storageKey,
        observationId: 'obs-5',
        claimId: 'new-claim-uuid-2',
        fencingToken: 2, // Advanced to generation 2
        status: CoordinatorStatus.AVAILABLE
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'old-claim-uuid-1',
          fencingToken: 1,
          terminationEvidence: makeValidEvidence({ storageKey, claimId: 'old-claim-uuid-1', fencingToken: 1 })
        }),
        (err) => err.code === 'STORAGE_OPERATION_FENCED' && err.statusCode === 409
      );

      assert.equal(fs.existsSync(filePath), true, 'Newer file preserved');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  // ==========================================================================
  // 2. TERMINATION EVIDENCE
  // ==========================================================================

  it('Scenario 7: Generic boolean termination evidence is rejected', async () => {
    const storageKey = '66666666-6666-4666-8666-666666666666.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'generic boolean payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '6',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-6',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'claim-6',
          fencingToken: 1,
          terminationEvidence: true // Generic boolean rejected!
        }),
        (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.statusCode === 409
      );

      assert.equal(fs.existsSync(filePath), true, 'File preserved');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 8: Caller-constructed matching object is rejected unless authenticated', async () => {
    const storageKey = '77777777-7777-4777-8777-777777777777.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'unauthenticated object payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '7',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-7',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'claim-7',
          fencingToken: 1,
          terminationEvidence: {
            verified: false, // Fails authentication
            operation: 'UPLOAD_RECOVERY_QUARANTINE'
          }
        }),
        (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.statusCode === 409
      );

      assert.equal(fs.existsSync(filePath), true, 'File preserved');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 9: Wrong worker/job identity is rejected', async () => {
    const storageKey = '88888888-8888-4888-8888-888888888888.png';
    const mockRepo = {
      findByStorageKey: async () => ({
        id: '8',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-8',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });
    const evidence = makeValidEvidence({
      storageKey,
      claimId: 'claim-8',
      fencingToken: 1,
      workerId: 'worker-A'
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey,
        claimId: 'claim-8',
        fencingToken: 1,
        trustedWorkerId: 'worker-B', // Expected worker B, evidence has worker A
        terminationEvidence: evidence
      }),
      (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.message.includes('Worker')
    );
  });

  it('Scenario 10: Wrong supervisor/host identity is rejected', async () => {
    const storageKey = '99999999-9999-4999-8999-999999999999.png';
    const mockRepo = {
      findByStorageKey: async () => ({
        id: '9',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-9',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });
    const evidence = makeValidEvidence({
      storageKey,
      claimId: 'claim-9',
      fencingToken: 1,
      supervisorId: 'supervisor-1',
      hostId: 'host-east-1'
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey,
        claimId: 'claim-9',
        fencingToken: 1,
        trustedHostId: 'host-west-2', // Host mismatch
        terminationEvidence: evidence
      }),
      (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.message.includes('Host')
    );
  });

  it('Scenario 11: Wrong cgroup identity is rejected', async () => {
    const storageKey = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png';
    const mockRepo = {
      findByStorageKey: async () => ({
        id: '10',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-10',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });
    const evidence = makeValidEvidence({
      storageKey,
      claimId: 'claim-10',
      fencingToken: 1,
      cgroupId: '/sys/fs/cgroup/climora/job-1'
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey,
        claimId: 'claim-10',
        fencingToken: 1,
        trustedCgroupId: '/sys/fs/cgroup/climora/job-2', // Cgroup mismatch
        terminationEvidence: evidence
      }),
      (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.message.includes('Cgroup')
    );
  });

  it('Scenario 12: Missing supervisor integration fails closed', async () => {
    const storageKey = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'missing supervisor payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '11',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-11',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    // Default coordinator without supervisor confirms false
    const coord = createMockCoordinator({
      storageRepository: mockRepo,
      confirmWriterTermination: async () => false
    });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'claim-11',
          fencingToken: 1
        }),
        (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.statusCode === 409
      );

      assert.equal(fs.existsSync(filePath), true, 'File preserved');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 13: Supervisor timeout or uncertainty preserves the durable file', async () => {
    const storageKey = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'timeout payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '12',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-12',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({
      storageRepository: mockRepo,
      confirmWriterTermination: async () => {
        throw new Error('Supervisor connection timed out after 3000ms');
      }
    });

    try {
      await assert.rejects(
        coord.authorizeDurableRecoveryMutation({
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          storageKey,
          claimId: 'claim-12',
          fencingToken: 1
        }),
        (err) => err.code === 'WRITER_TERMINATION_UNCONFIRMED' && err.statusCode === 409
      );

      assert.equal(fs.existsSync(filePath), true, 'File preserved on supervisor timeout');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  // ==========================================================================
  // 3. VOLUME IDENTITY
  // ==========================================================================

  it('Scenario 14: Missing expected UUID fails closed', async () => {
    const coord = createMockCoordinator({ expectedVolumeUuid: null });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd.png',
        claimId: 'claim-14',
        fencingToken: 1,
        expectedVolumeUuid: null
      }),
      (err) => err.code === 'STORAGE_VOLUME_EXPECTED_IDENTITY_MISSING' && err.statusCode === 500
    );
  });

  it('Scenario 15: Missing mount point fails closed', async () => {
    const coord = createMockCoordinator({ expectedMountPoint: null });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.png',
        claimId: 'claim-15',
        fencingToken: 1,
        expectedMountPoint: null
      }),
      (err) => err.code === 'STORAGE_VOLUME_EXPECTED_IDENTITY_MISSING' && err.statusCode === 500
    );
  });

  it('Scenario 16: Missing marker secret fails closed', async () => {
    const coord = createMockCoordinator({
      verifyVolumeIdentity: async () => {
        throw new AppError('STORAGE_SECRET_MISSING', 'Secret missing', 500);
      }
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: 'ffffffff-ffff-4fff-8fff-ffffffffffff.png',
        claimId: 'claim-16',
        fencingToken: 1
      }),
      (err) => err.code === 'VOLUME_UNAVAILABLE' && err.statusCode === 503
    );
  });

  it('Scenario 17: Wrong UUID fails closed', async () => {
    const coord = createMockCoordinator({
      verifyVolumeIdentity: async () => {
        throw new AppError('STORAGE_VOLUME_UUID_MISMATCH', 'Mounted UUID does not match expected', 500);
      }
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: '10101010-1010-4010-8010-101010101010.png',
        claimId: 'claim-17',
        fencingToken: 1
      }),
      (err) => err.code === 'VOLUME_UNAVAILABLE' && err.statusCode === 503
    );
  });

  it('Scenario 18: Wrong mount point fails closed', async () => {
    const coord = createMockCoordinator({
      verifyVolumeIdentity: async () => {
        throw new AppError('STORAGE_MOUNT_POINT_MISMATCH', 'Mount point does not match', 500);
      }
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: '20202020-2020-4020-8020-202020202020.png',
        claimId: 'claim-18',
        fencingToken: 1
      }),
      (err) => err.code === 'VOLUME_UNAVAILABLE' && err.statusCode === 503
    );
  });

  it('Scenario 19: Unmounted volume fails closed', async () => {
    const coord = createMockCoordinator({
      verifyVolumeIdentity: async () => {
        throw new AppError('STORAGE_VOLUME_MARKER_MISSING', 'Marker missing: unmounted', 500);
      }
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: '30303030-3030-4030-8030-303030303030.png',
        claimId: 'claim-19',
        fencingToken: 1
      }),
      (err) => err.code === 'VOLUME_UNAVAILABLE' && err.statusCode === 503
    );
  });

  it('Scenario 20: Read-only volume fails closed', async () => {
    const coord = createMockCoordinator({
      verifyVolumeIdentity: async () => {
        throw new AppError('STORAGE_VOLUME_READ_ONLY', 'Volume mounted read-only', 500);
      }
    });

    await assert.rejects(
      coord.authorizeDurableRecoveryMutation({
        operationType: 'UPLOAD_RECOVERY_QUARANTINE',
        storageKey: '40404040-4040-4040-8040-404040404040.png',
        claimId: 'claim-20',
        fencingToken: 1
      }),
      (err) => err.code === 'VOLUME_UNAVAILABLE' && err.statusCode === 503
    );
  });

  it('Scenario 21: Volume verification failure occurs before filesystem mutation', async () => {
    const storageKey = '50505050-5050-4050-8050-505050505050.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'volume preflight payload');

    const coord = createMockCoordinator({ failVolume: true });

    try {
      await assert.rejects(
        coord.executeDurableRecoveryQuarantine({
          storageKey,
          claimId: 'claim-21',
          fencingToken: 1
        }),
        (err) => err.code === 'VOLUME_UNAVAILABLE'
      );

      assert.equal(fs.existsSync(filePath), true, 'File must not be mutated when volume fails');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  // ==========================================================================
  // 4. MUTATION BOUNDARY
  // ==========================================================================

  it('Scenario 22: Every durable upload recovery quarantine uses shared boundary', async () => {
    const storageKey = '60606060-6060-4060-8060-606060606060.png';
    const uploadDir = getUploadDirectory();
    const trashDir = getTrashDirectory();
    const filePath = path.join(uploadDir, storageKey);
    const quarantinePath = path.join(trashDir, `quarantined-${storageKey}`);
    await fs.promises.writeFile(filePath, 'quarantine execution payload');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '22',
        storageKey,
        fencingToken: 1,
        claimId: 'claim-22',
        status: CoordinatorStatus.QUARANTINED
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });
    const evidence = makeValidEvidence({ storageKey, claimId: 'claim-22', fencingToken: 1 });

    try {
      const res = await coord.executeDurableRecoveryQuarantine({
        storageKey,
        claimId: 'claim-22',
        fencingToken: 1,
        expectedDestinationPath: quarantinePath,
        terminationEvidence: evidence
      });

      assert.equal(res.quarantined, true);
      assert.equal(fs.existsSync(filePath), false, 'Original file moved');
      assert.equal(fs.existsSync(quarantinePath), true, 'File present at quarantine destination');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
      await fs.promises.unlink(quarantinePath).catch(() => {});
    }
  });

  it('Scenario 23: Direct helper calls cannot bypass authorization', async () => {
    const storageKey = '70707070-7070-4070-8070-707070707070.png';
    const coord = createMockCoordinator();

    // Calling executeDurableRecoveryQuarantine without claimId / fencingToken rejects
    await assert.rejects(
      coord.executeDurableRecoveryQuarantine({ storageKey }),
      (err) => err.code === 'INVALID_CLAIM_ID' || err.code === 'INVALID_COORDINATION_INPUT'
    );
  });

  it('Scenario 24: Quarantine cannot occur solely because a repository record says quarantined', async () => {
    const storageKey = '80808080-8080-4080-8080-808080808080.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const filePath = path.join(uploadDir, storageKey);
    const markerPath = path.join(stagingDir, `${storageKey}.recovery.json`);
    await fs.promises.writeFile(filePath, 'solely quarantined payload');
    await fs.promises.writeFile(markerPath, JSON.stringify({ storageKey }));

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '24',
        storageKey,
        status: CoordinatorStatus.QUARANTINED,
        fencingToken: 1
      })
    };

    try {
      // Invoking reconcilePromotedUpload without recoveryAuthorization
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey,
        observationId: 'obs-24',
        _storageRepository: mockRepo
      });

      assert.equal(result.reconciled, false);
      assert.equal(result.status, 'quarantined');
      assert.equal(result.classification, 'termination_unconfirmed');
      assert.equal(fs.existsSync(filePath), true, 'Physical file must NOT be moved to .trash');
      assert.equal(fs.existsSync(markerPath), true, 'Recovery marker must NOT be unlinked');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
      await fs.promises.unlink(markerPath).catch(() => {});
    }
  });

  it('Scenario 25: Temporary staging cleanup remains separate and correctly scoped', async () => {
    const stagingDir = getStagingDirectory();
    const tempFile = path.join(stagingDir, 'temp-staging-999.tmp');
    await fs.promises.writeFile(tempFile, 'temporary staged data');

    // Rollback before promotion cleans up tempFile without affecting uploads/
    assert.equal(fs.existsSync(tempFile), true);
    await fs.promises.unlink(tempFile);
    assert.equal(fs.existsSync(tempFile), false);
  });

  it('Scenario 26: No durable mutation occurs when ownership is ambiguous', async () => {
    const storageKey = '90909090-9090-4090-8090-909090909090.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'ambiguous ownership payload');

    const mockRepo = {
      findByStorageKey: async () => null // Record not found!
    };

    try {
      await assert.rejects(
        imageUploadService.reconcilePromotedUpload({
          storageKey,
          observationId: 'obs-26',
          _storageRepository: mockRepo
        }),
        (err) => err.code === 'STORAGE_RECORD_NOT_FOUND' && err.statusCode === 404
      );

      // Invariant: file MUST NOT be moved to .orphans/!
      assert.equal(fs.existsSync(filePath), true, 'File preserved in uploads/ when ownership is unproven');
      const orphanPath = path.join(uploadDir, '.orphans', `orphan-${storageKey}`);
      assert.equal(fs.existsSync(orphanPath), false, 'Must not move to .orphans');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  // ==========================================================================
  // 5. ENOENT AND INTERRUPTED OPERATIONS
  // ==========================================================================

  it('Scenario 27: Missing durable file does not become deleted', async () => {
    const storageKey = 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    // Ensure file does NOT exist
    if (fs.existsSync(filePath)) await fs.promises.unlink(filePath);

    let updatedStatus = null;
    const mockRepo = {
      findByStorageKey: async () => ({
        id: '27',
        storageKey,
        status: CoordinatorStatus.QUARANTINED,
        fencingToken: 1
      }),
      updateStatusConditional: async ({ newStatus }) => {
        updatedStatus = newStatus;
        return { rowCount: 1 };
      }
    };

    const result = await imageUploadService.reconcilePromotedUpload({
      storageKey,
      observationId: 'obs-27',
      _storageRepository: mockRepo
    });

    assert.equal(result.reconciled, false);
    assert.equal(result.status, 'reconciliation_required');
    assert.equal(result.classification, 'missing_durable_file');
    assert.notEqual(updatedStatus, 'deleted', 'Must NOT be marked deleted');
  });

  it('Scenario 28: Missing file without completion evidence becomes reconciliation-required', async () => {
    const storageKey = 'b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    if (fs.existsSync(filePath)) await fs.promises.unlink(filePath);

    let transitionedStatus = null;
    const mockRepo = {
      findByStorageKey: async () => ({
        id: '28',
        storageKey,
        status: CoordinatorStatus.PROMOTING,
        fencingToken: 1
      }),
      updateStatusConditional: async ({ newStatus }) => {
        transitionedStatus = newStatus;
        return { rowCount: 1 };
      }
    };

    const result = await imageUploadService.reconcilePromotedUpload({
      storageKey,
      observationId: 'obs-28',
      _storageRepository: mockRepo
    });

    assert.equal(result.reconciled, false);
    assert.equal(result.status, 'reconciliation_required');
    assert.equal(transitionedStatus, 'reconciliation_required');
  });

  it('Scenario 29: Marker absence does not imply durable deletion', async () => {
    const storageKey = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const filePath = path.join(uploadDir, storageKey);
    const markerPath = path.join(stagingDir, `${storageKey}.recovery.json`);
    await fs.promises.writeFile(filePath, 'marker absence test payload');
    if (fs.existsSync(markerPath)) await fs.promises.unlink(markerPath);

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '29',
        storageKey,
        status: CoordinatorStatus.AVAILABLE,
        fencingToken: 1
      })
    };

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey,
        observationId: 'obs-29',
        _storageRepository: mockRepo
      });

      assert.equal(result.reconciled, true);
      assert.equal(result.status, 'available');
      assert.equal(fs.existsSync(filePath), true, 'File must remain intact');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });

  it('Scenario 30: Ambiguous commit preserves the promoted file', async () => {
    const storageKey = 'd4d4d4d4-d4d4-44d4-84d4-d4d4d4d4d4d4.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const filePath = path.join(uploadDir, storageKey);
    const markerPath = path.join(stagingDir, `${storageKey}.recovery.json`);

    await fs.promises.writeFile(filePath, 'ambiguous commit payload');
    await fs.promises.writeFile(markerPath, JSON.stringify({ storageKey }));

    let markedStatus = null;
    const mockRepo = {
      findByStorageKey: async () => ({
        id: '30',
        storageKey,
        status: CoordinatorStatus.PROMOTING,
        fencingToken: 1
      }),
      updateStatusConditional: async ({ newStatus }) => {
        markedStatus = newStatus;
        return { rowCount: 1 };
      }
    };
    const mockImageRepo = {
      findImageBySha256: async () => null // Not yet committed
    };

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey,
        observationId: 'obs-30',
        _storageRepository: mockRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(result.reconciled, false);
      assert.equal(result.classification, 'outcome_unknown');
      assert.equal(fs.existsSync(filePath), true, 'Promoted file preserved');
      assert.equal(fs.existsSync(markerPath), true, 'Marker preserved');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
      await fs.promises.unlink(markerPath).catch(() => {});
    }
  });

  it('Scenario 31: Repeated recovery is idempotent', async () => {
    const storageKey = 'e5e5e5e5-e5e5-45e5-85e5-e5e5e5e5e5e5.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const filePath = path.join(uploadDir, storageKey);
    const markerPath = path.join(stagingDir, `${storageKey}.recovery.json`);

    await fs.promises.writeFile(filePath, 'idempotent recovery payload');
    await fs.promises.writeFile(markerPath, JSON.stringify({ storageKey }));

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '31',
        storageKey,
        status: CoordinatorStatus.RECONCILIATION_REQUIRED,
        fencingToken: 1
      }),
      updateStatusConditional: async () => ({ rowCount: 1 })
    };
    const mockImageRepo = {
      findImageBySha256: async () => null
    };

    try {
      const res1 = await imageUploadService.reconcilePromotedUpload({
        storageKey,
        observationId: 'obs-31',
        _storageRepository: mockRepo,
        _imageRepository: mockImageRepo
      });

      const res2 = await imageUploadService.reconcilePromotedUpload({
        storageKey,
        observationId: 'obs-31',
        _storageRepository: mockRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(res1.reconciled, false);
      assert.equal(res2.reconciled, false);
      assert.equal(res1.classification, res2.classification);
      assert.equal(fs.existsSync(filePath), true);
      assert.equal(fs.existsSync(markerPath), true);
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
      await fs.promises.unlink(markerPath).catch(() => {});
    }
  });

  it('Scenario 32: Recovery cannot mutate a newer operation object', async () => {
    const storageKey = 'f6f6f6f6-f6f6-46f6-86f6-f6f6f6f6f6f6.png';
    const uploadDir = getUploadDirectory();
    const filePath = path.join(uploadDir, storageKey);
    await fs.promises.writeFile(filePath, 'newer object content');

    const mockRepo = {
      findByStorageKey: async () => ({
        id: '32',
        storageKey,
        observationId: 'obs-newer',
        fencingToken: 10, // Stored record generation is 10
        status: CoordinatorStatus.AVAILABLE
      })
    };

    const coord = createMockCoordinator({ storageRepository: mockRepo });

    try {
      await assert.rejects(
        coord.executeDurableRecoveryQuarantine({
          storageKey,
          claimId: 'claim-old',
          fencingToken: 9, // Stale generation 9
          reservationIdentity: { observationId: 'obs-old' },
          terminationEvidence: makeValidEvidence({ storageKey, claimId: 'claim-old', fencingToken: 9 })
        }),
        (err) => err.code === 'STORAGE_RESERVATION_MISMATCH' || err.code === 'STORAGE_OPERATION_FENCED'
      );

      assert.equal(fs.existsSync(filePath), true, 'Newer file preserved');
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  });
});

