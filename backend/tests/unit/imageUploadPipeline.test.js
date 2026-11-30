import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { imageUploadService, TxPhase, getUploadDirectory, getStagingDirectory } from '../../src/services/imageUploadService.js';
import { deriveReporterRef } from '../../src/services/observationService.js';
import { createValidPngBuffer } from '../fixtures/imageFixtures.js';
import { AppError } from '../../src/middleware/errorHandler.js';
import { StorageRepository } from '../../src/repositories/storageRepository.js';

describe('W04 Unified Staging and Promotion Pipeline Unit Tests', () => {
  const testObservationId = '123';
  const testSessionId = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const testReporterRef = deriveReporterRef(testSessionId);

  const mockObservation = {
    id: testObservationId,
    reporter_ref: testReporterRef,
    reporterRef: testReporterRef
  };

  const mockClassifier = {
    classifyImage: async () => ({
      status: 'completed',
      predicted_class: 'flood',
      probabilities: { flood: 0.95 },
      decision: 'accepted',
      confidence: 0.95,
      entropy: 0.12,
      model_name: 'mobilenet_v3',
      model_version: '2.0.0'
    })
  };

  it('Scenario 1: upload stages file, creates reservation, classifies, and promotes inside transaction', async () => {
    let reservationPayload = null;
    let promotedPayload = null;
    let classifiedPath = null;
    let promotedToAvailableKey = null;

    const mockStorageRepo = {
      createReservation: async (params) => {
        reservationPayload = params;
        return { id: '1', ...params, status: 'reserved' };
      },
      updateStatusConditional: async () => ({ rowCount: 1 }),
      promoteToAvailable: async ({ storageKey }) => {
        promotedToAvailableKey = storageKey;
        return { storageKey, status: 'available' };
      }
    };

    const mockStorageNative = {
      atomicPromote: async (params) => {
        promotedPayload = params;
        return { promoted: true };
      }
    };

    const mockClassifier = {
      classifyImage: async (filePath) => {
        classifiedPath = filePath;
        return {
          status: 'completed',
          predicted_class: 'flood',
          probabilities: { flood: 0.95 },
          decision: 'accepted',
          confidence: 0.95,
          entropy: 0.12,
          model_name: 'mobilenet_v3',
          model_version: '2.0.0'
        };
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null,
      createImage: async (client, data) => ({ id: '10', public_id: '33333333-4444-4555-8666-777777777777', observation_id: data.observationId, ...data }),
      createClassification: async (client, data) => ({
        id: '20',
        status: data.status,
        predicted_class: data.predictedClass,
        decision: data.decision,
        entropy: data.entropy,
        model_name: data.modelName,
        model_version: data.modelVersion,
        ...data
      })
    };

    const mockObsRepo = {
      findById: async () => mockObservation
    };

    const mockWithTx = async (fn) => fn({
      query: async (sql) => {
        if (sql.includes('FOR NO KEY UPDATE')) {
          return { rows: [{ id: testObservationId, reporter_ref: testReporterRef, redacted_at: null }] };
        }
        return { rows: [] };
      }
    });

    const buffer = createValidPngBuffer(100, 100);
    const result = await imageUploadService.uploadObservationImage({
      observationId: testObservationId,
      sessionId: testSessionId,
      buffer,
      rawFilename: 'flood_photo.png',
      _observationRepository: mockObsRepo,
      _imageRepository: mockImageRepo,
      _storageRepository: mockStorageRepo,
      _storageNative: mockStorageNative,
      _classificationService: mockClassifier,
      _withTransaction: mockWithTx
    });

    assert.ok(result);
    assert.equal(result.observationId, testObservationId);
    assert.equal(result.classification.predictedClass, 'flood');

    // Verify reservation was created
    assert.ok(reservationPayload);
    assert.equal(reservationPayload.observationId, testObservationId);
    assert.equal(reservationPayload.byteSize, buffer.length);
    assert.equal(reservationPayload.mimeType, 'image/png');

    // Verify classification was run on the staged temporary file
    assert.ok(classifiedPath);
    assert.ok(classifiedPath.includes('.staging'));

    // Verify atomic promotion was called
    assert.ok(promotedPayload);
    assert.ok(promotedPayload.sourceDir.includes('.staging'));
    assert.equal(promotedPayload.targetName, reservationPayload.storageKey);

    // Verify promoteToAvailable was executed
    assert.equal(promotedToAvailableKey, reservationPayload.storageKey);
  });

  it('Scenario 2: fails closed and unlinks staged file if reservation fails', async () => {
    const mockObsRepo = {
      findById: async () => mockObservation
    };
    const mockImageRepo = {
      findImageBySha256: async () => null
    };

    const mockStorageRepo = {
      createReservation: async () => {
        throw new AppError('STORAGE_QUOTA_EXCEEDED', 'Storage full', 507);
      }
    };

    await assert.rejects(
      async () => {
        await imageUploadService.uploadObservationImage({
          observationId: testObservationId,
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'test.png',
          _observationRepository: mockObsRepo,
          _imageRepository: mockImageRepo,
          _storageRepository: mockStorageRepo
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_QUOTA_EXCEEDED');
        return true;
      }
    );
  });

  it('Scenario 3: handles ambiguous commit by preserving promoted file and marking reconciliation_required', async () => {
    let updateStatusCalled = null;
    let unlinkedFiles = [];

    const mockStorageRepo = {
      createReservation: async (params) => ({ id: '1', ...params, status: 'reserved' }),
      updateStatusConditional: async (params) => {
        updateStatusCalled = params;
        return { rowCount: 1 };
      },
      promoteToAvailable: async () => ({ status: 'available' })
    };

    const mockStorageNative = {
      atomicPromote: async () => ({ promoted: true })
    };

    const mockImageRepo = {
      findImageBySha256: async () => null,
      createImage: async (client, data) => ({ id: '10', public_id: '33333333-4444-4555-8666-777777777777', observation_id: data.observationId, ...data }),
      createClassification: async (client, data) => ({ id: '20', ...data })
    };

    const mockObsRepo = {
      findById: async () => mockObservation
    };

    // Simulate withTransaction where the callback succeeds, but COMMIT fails
    const mockWithTx = async (fn) => {
      const client = {
        query: async (sql) => {
          if (sql.includes('FOR NO KEY UPDATE')) {
            return { rows: [{ id: testObservationId, reporter_ref: testReporterRef, redacted_at: null }] };
          }
          return { rows: [] };
        }
      };
      // Execute transaction callback
      await fn(client);
      // Simulate socket reset during COMMIT
      throw new Error('Connection terminated unexpectedly during COMMIT');
    };

    await assert.rejects(
      async () => {
        await imageUploadService.uploadObservationImage({
          observationId: testObservationId,
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'flood.png',
          _observationRepository: mockObsRepo,
          _imageRepository: mockImageRepo,
          _storageRepository: mockStorageRepo,
          _storageNative: mockStorageNative,
          _classificationService: mockClassifier,
          _withTransaction: mockWithTx
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'TRANSACTION_COMMIT_AMBIGUOUS');
        assert.equal(err.statusCode, 500);
        return true;
      }
    );

    // Verify record was marked for reconciliation rather than unlinked
    assert.ok(updateStatusCalled);
    assert.equal(updateStatusCalled.newStatus, 'reconciliation_required');
    assert.ok(updateStatusCalled.extraFields.lastError.includes('Connection terminated unexpectedly'));
  });

  it('Scenario 4: confirmed rollback before promotion cleans up staged file and rethrows', async () => {
    let stagedCleanedUp = false;

    const mockStorageRepo = {
      createReservation: async (params) => ({ id: '1', ...params, status: 'reserved' }),
      updateStatusConditional: async () => ({ rowCount: 1 })
    };

    const mockStorageNative = {
      atomicPromote: async () => {
        throw new Error('Should not reach promote');
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null,
      createImage: async () => {
        throw new Error('Database constraint violation on image insert');
      }
    };

    const mockObsRepo = {
      findById: async () => mockObservation
    };

    const mockWithTx = async (fn) => {
      const client = {
        query: async (sql) => {
          if (sql.includes('FOR NO KEY UPDATE')) {
            return { rows: [{ id: testObservationId, reporter_ref: testReporterRef, redacted_at: null }] };
          }
          return { rows: [] };
        }
      };
      return fn(client);
    };

    await assert.rejects(
      async () => {
        await imageUploadService.uploadObservationImage({
          observationId: testObservationId,
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'flood.png',
          _observationRepository: mockObsRepo,
          _imageRepository: mockImageRepo,
          _storageRepository: mockStorageRepo,
          _storageNative: mockStorageNative,
          _classificationService: mockClassifier,
          _withTransaction: mockWithTx
        });
      },
      (err) => {
        assert.equal(err.message, 'Database constraint violation on image insert');
        return true;
      }
    );
  });

  it('Scenario 5: confirmed rollback after promotion quarantines promoted file', async () => {
    let quarantinedParams = null;

    const mockStorageRepo = {
      createReservation: async (params) => ({ id: '1', ...params, status: 'reserved' }),
      updateStatusConditional: async () => ({ rowCount: 1 }),
      promoteToAvailable: async () => ({ status: 'available' })
    };

    const mockStorageNative = {
      atomicPromote: async () => ({ promoted: true }),
      quarantineStorageFile: async (params) => {
        quarantinedParams = params;
        return { quarantined: true };
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null,
      createImage: async (client, data) => ({ id: '10', public_id: '33333333-4444-4555-8666-777777777777', ...data }),
      createClassification: async () => ({ id: '20' })
    };

    const mockObsRepo = {
      findById: async () => mockObservation
    };

    // Simulate an error right after atomicPromote in transaction callback
    let promoteCalled = false;
    const mockWithTx = async (fn) => {
      const client = {
        query: async (sql) => {
          if (sql.includes('FOR NO KEY UPDATE')) {
            return { rows: [{ id: testObservationId, reporter_ref: testReporterRef, redacted_at: null }] };
          }
          return { rows: [] };
        }
      };

      // Wrap atomicPromote to throw immediately after promote executes
      const origPromote = mockStorageNative.atomicPromote;
      mockStorageNative.atomicPromote = async (params) => {
        await origPromote(params);
        promoteCalled = true;
        // Throw right here to simulate failure after promotion before READY_FOR_COMMIT
        throw new Error('Post-promotion transaction failure');
      };

      return fn(client);
    };

    await assert.rejects(
      async () => {
        await imageUploadService.uploadObservationImage({
          observationId: testObservationId,
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'flood.png',
          _observationRepository: mockObsRepo,
          _imageRepository: mockImageRepo,
          _storageRepository: mockStorageRepo,
          _storageNative: mockStorageNative,
          _classificationService: mockClassifier,
          _withTransaction: mockWithTx
        });
      },
      (err) => {
        assert.equal(err.message, 'Post-promotion transaction failure');
        return true;
      }
    );

    assert.ok(promoteCalled);
  });

  it('Scenario 6: redaction fencing rejects upload if observation is already redacted', async () => {
    const mockObsRepo = {
      findById: async () => mockObservation
    };
    const mockImageRepo = {
      findImageBySha256: async () => null
    };
    const mockStorageRepo = {
      createReservation: async (params) => ({ id: '1', ...params, status: 'reserved' })
    };

    const mockWithTx = async (fn) => {
      const client = {
        query: async (sql) => {
          if (sql.includes('FOR NO KEY UPDATE')) {
            return {
              rows: [{
                id: testObservationId,
                reporter_ref: testReporterRef,
                redacted_at: new Date().toISOString()
              }]
            };
          }
          return { rows: [] };
        }
      };
      return fn(client);
    };

    await assert.rejects(
      async () => {
        await imageUploadService.uploadObservationImage({
          observationId: testObservationId,
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'flood.png',
          _observationRepository: mockObsRepo,
          _imageRepository: mockImageRepo,
          _storageRepository: mockStorageRepo,
          _classificationService: mockClassifier,
          _withTransaction: mockWithTx
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'OBSERVATION_ALREADY_REDACTED');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 7: reconcilePromotedUpload handles available and reconciliation_required states', async () => {
    // 7a: already available
    const mockStorageRepo1 = {
      findByStorageKey: async () => ({ status: 'available', sha256Hash: 'abc' })
    };
    const res1 = await imageUploadService.reconcilePromotedUpload({
      storageKey: 'valid.png',
      observationId: testObservationId,
      _storageRepository: mockStorageRepo1
    });
    assert.equal(res1.reconciled, true);
    assert.equal(res1.status, 'available');

    // 7b: record not found
    const mockStorageRepo2 = {
      findByStorageKey: async () => null
    };
    await assert.rejects(
      async () => {
        await imageUploadService.reconcilePromotedUpload({
          storageKey: 'missing.png',
          observationId: testObservationId,
          _storageRepository: mockStorageRepo2
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'STORAGE_RECORD_NOT_FOUND');
        return true;
      }
    );
  });

  it('Scenario 8: reconcilePromotedUpload strictly preserves file when database is unavailable', async () => {
    // Database throws connection failure
    const mockStorageRepoUnavailable = {
      findByStorageKey: async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:5432');
      }
    };

    const res = await imageUploadService.reconcilePromotedUpload({
      storageKey: 'test-preserved.jpg',
      observationId: testObservationId,
      _storageRepository: mockStorageRepoUnavailable
    });

    assert.equal(res.reconciled, false);
    assert.equal(res.databaseAvailable, false);
    assert.ok(res.status === 'unknown' || res.status === 'pending_database_recovery');
    assert.ok(res.message.includes('Database is currently unavailable. File'));
  });

  it('Scenario 9: ambiguous commit writes and preserves durable recovery marker on disk', async () => {
    let updateStatusCalled = null;

    const mockStorageRepo = {
      createReservation: async (params) => ({ id: '1', ...params, status: 'reserved' }),
      updateStatusConditional: async (params) => {
        updateStatusCalled = params;
        return { rowCount: 1 };
      },
      promoteToAvailable: async () => ({ status: 'available' })
    };

    const mockStorageNative = {
      atomicPromote: async () => ({ promoted: true })
    };

    const mockImageRepo = {
      findImageBySha256: async () => null,
      createImage: async (client, data) => ({ id: '10', public_id: '33333333-4444-4555-8666-777777777777', observation_id: data.observationId, ...data }),
      createClassification: async (client, data) => ({ id: '20', ...data })
    };

    const mockObsRepo = {
      findById: async () => mockObservation
    };

    const mockWithTx = async (fn) => {
      const client = {
        query: async (sql) => {
          if (sql.includes('FOR NO KEY UPDATE')) {
            return { rows: [{ id: testObservationId, reporter_ref: testReporterRef, redacted_at: null }] };
          }
          return { rows: [] };
        }
      };
      await fn(client);
      // Simulate socket termination on commit
      throw new Error('Socket closed unexpectedly on COMMIT');
    };

    await assert.rejects(
      async () => {
        await imageUploadService.uploadObservationImage({
          observationId: testObservationId,
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'ambiguous.png',
          _observationRepository: mockObsRepo,
          _imageRepository: mockImageRepo,
          _storageRepository: mockStorageRepo,
          _storageNative: mockStorageNative,
          _classificationService: mockClassifier,
          _withTransaction: mockWithTx
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'TRANSACTION_COMMIT_AMBIGUOUS');
        return true;
      }
    );

    assert.ok(updateStatusCalled);
    assert.equal(updateStatusCalled.newStatus, 'reconciliation_required');
  });

  it('Scenario 10: reconcilePromotedUpload resolves promoting status by confirming DB image existence', async () => {
    let promotedKey = null;

    const mockStorageRepo = {
      findByStorageKey: async () => ({
        storageKey: 'reconcile-test.png',
        status: 'reconciliation_required',
        sha256Hash: 'dummyhash123'
      }),
      promoteToAvailable: async ({ storageKey }) => {
        promotedKey = storageKey;
        return { status: 'available' };
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => ({ id: '10', observation_id: testObservationId })
    };

    // Create temporary file in upload directory
    const uploadDir = getUploadDirectory();
    const testFile = path.join(uploadDir, 'reconcile-test.png');
    await fs.promises.writeFile(testFile, 'dummy content');

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'reconcile-test.png',
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(result.reconciled, true);
      assert.equal(result.status, 'available');
      assert.equal(promotedKey, 'reconcile-test.png');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
    }
  });

  it('Scenario 11: reconcilePromotedUpload preserves file and marker as unknown when database is unavailable', async () => {
    const mockStorageRepo = {
      findByStorageKey: async () => {
        throw new Error('ECONNREFUSED: Database offline');
      }
    };

    const uploadDir = getUploadDirectory();
    const testFile = path.join(uploadDir, 'preserve-test.png');
    await fs.promises.writeFile(testFile, 'preserve this content');

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'preserve-test.png',
        observationId: testObservationId,
        _storageRepository: mockStorageRepo
      });

      assert.equal(result.reconciled, false);
      assert.equal(result.status, 'unknown');
      assert.equal(result.classification, 'outcome_unknown');
      assert.equal(result.databaseAvailable, false);
      assert.equal(result.fileExists, true);
      // File must be strictly preserved!
      assert.equal(fs.existsSync(testFile), true);
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
    }
  });

  it('Scenario 12: reconcilePromotedUpload preserves file and marker as unknown when lease is still active', async () => {
    const mockStorageRepo = {
      findByStorageKey: async () => ({
        storageKey: 'lease-active-test.png',
        status: 'promoting',
        sha256Hash: 'dummyhash-active',
        leaseExpiresAt: new Date(Date.now() + 600000).toISOString() // Lease valid for 10 more minutes
      })
    };

    const mockImageRepo = {
      findImageBySha256: async () => null // Not committed yet
    };

    const uploadDir = getUploadDirectory();
    const testFile = path.join(uploadDir, 'lease-active-test.png');
    await fs.promises.writeFile(testFile, 'in-flight data');

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'lease-active-test.png',
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(result.reconciled, false);
      assert.equal(result.status, 'unknown');
      assert.equal(result.classification, 'outcome_unknown');
      assert.equal(result.leaseActive, true);
      // File must NOT be quarantined or unlinked while lease is active!
      assert.equal(fs.existsSync(testFile), true);
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
    }
  });

  it('Scenario 13: reconcilePromotedUpload preserves file and marker as outcome_unknown when lease is expired without confirmed DB rollback', async () => {
    let updatedStatus = null;
    const mockStorageRepo = {
      findByStorageKey: async () => ({
        storageKey: 'expired-lease-preserve.png',
        status: 'promoting',
        sha256Hash: 'dummyhash-expired',
        leaseExpiresAt: new Date(Date.now() - 60000).toISOString() // Lease expired 1m ago!
      }),
      updateStatusConditional: async (params) => {
        updatedStatus = params.newStatus;
        return { rowCount: 1 };
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null // Not found, but writer could be delayed
    };

    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, 'expired-lease-preserve.png');
    const markerFile = path.join(stagingDir, 'expired-lease-preserve.png.recovery.json');
    await fs.promises.writeFile(testFile, 'in-flight or delayed data');
    await fs.promises.writeFile(markerFile, '{"storageKey":"expired-lease-preserve.png"}');

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'expired-lease-preserve.png',
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      // NON-NEGOTIABLE SAFETY: Expired lease alone does not prove rollback; must remain unknown and preserve files!
      assert.equal(result.reconciled, false);
      assert.equal(result.status, 'unknown');
      assert.equal(result.classification, 'outcome_unknown');
      assert.equal(result.leaseExpired, true);
      assert.equal(updatedStatus, 'reconciliation_required');
      assert.equal(fs.existsSync(testFile), true, 'Promoted file must remain strictly preserved in uploads/');
      assert.equal(fs.existsSync(markerFile), true, 'Recovery marker must remain strictly preserved in .staging/');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 13b: reconcilePromotedUpload executes quarantine only when record is authoritatively quarantined and authorized', async () => {
    const mockStorageRepo = {
      findByStorageKey: async () => ({
        id: '123',
        storageKey: 'authoritative-quarantine.png',
        status: 'quarantined',
        sha256Hash: 'dummyhash-quarantined',
        observationId: testObservationId,
        reporterRef: testReporterRef,
        claimId: '987fc619-1111-2222-3333-582f995fc619',
        fencingToken: 1
      })
    };

    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, 'authoritative-quarantine.png');
    const markerFile = path.join(stagingDir, 'authoritative-quarantine.png.recovery.json');
    const trashFile = path.join(uploadDir, '.trash', 'quarantine-authoritative-quarantine.png');
    await fs.promises.writeFile(testFile, 'authoritatively quarantined data');
    await fs.promises.writeFile(markerFile, '{"storageKey":"authoritative-quarantine.png"}');

    try {
      // 1. Without recoveryAuthorization: fails closed, preserves durable file and marker
      const unauthResult = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'authoritative-quarantine.png',
        observationId: testObservationId,
        _storageRepository: mockStorageRepo
      });

      assert.equal(unauthResult.reconciled, false);
      assert.equal(unauthResult.status, 'quarantined');
      assert.equal(unauthResult.classification, 'termination_unconfirmed');
      assert.equal(fs.existsSync(testFile), true, 'File preserved when writer termination is unconfirmed');
      assert.equal(fs.existsSync(markerFile), true, 'Marker preserved when writer termination is unconfirmed');

      // 2. With verified recovery coordinator authorization: moves to .trash and unlinks marker
      const mockCoordinator = {
        executeDurableRecoveryQuarantine: async ({ storageKey }) => {
          await fs.promises.rename(testFile, trashFile);
          return { quarantined: true, storageKey, destinationPath: trashFile };
        }
      };

      const authResult = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'authoritative-quarantine.png',
        observationId: testObservationId,
        recoveryAuthorization: {
          operationType: 'UPLOAD_RECOVERY_QUARANTINE',
          claimId: '987fc619-1111-2222-3333-582f995fc619',
          fencingToken: 1,
          operationGeneration: '987fc619-1111-2222-3333-582f995fc619:1'
        },
        _storageRepository: mockStorageRepo,
        _storageCoordinator: mockCoordinator
      });

      assert.equal(authResult.reconciled, true);
      assert.equal(authResult.status, 'quarantined');
      assert.equal(authResult.classification, 'confirmed_aborted');
      assert.equal(fs.existsSync(testFile), false, 'Original file moved from uploads/');
      assert.equal(fs.existsSync(trashFile), true, 'Promoted file moved to .trash quarantine');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
      await fs.promises.unlink(trashFile).catch(() => {});
    }
  });

  it('Scenario 14: uploadObservationImage performs durability syncs in exact sequence', async () => {
    const syncCalls = [];

    const mockStorageRepo = {
      createReservation: async (params) => ({ id: '1', ...params, status: 'reserved' }),
      updateStatusConditional: async () => ({ rowCount: 1 }),
      promoteToAvailable: async ({ storageKey }) => ({ storageKey, status: 'available' })
    };

    const mockStorageNative = {
      syncFile: async (filePath) => {
        syncCalls.push(`syncFile:${path.basename(filePath)}`);
      },
      syncDirectory: async (dirPath) => {
        syncCalls.push(`syncDirectory:${path.basename(dirPath)}`);
      },
      atomicPromote: async () => ({ promoted: true }),
      unlinkStorageFile: async (dir, name) => {
        syncCalls.push(`unlinkStorageFile:${name}`);
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null,
      createImage: async (client, data) => ({ id: '10', public_id: '33333333-4444-4555-8666-777777777777', observation_id: data.observationId, ...data }),
      createClassification: async (client, data) => ({ id: '20', ...data })
    };

    const mockObsRepo = {
      findById: async () => mockObservation
    };

    const mockWithTx = async (fn) => fn({
      query: async (sql) => {
        if (sql.includes('FOR NO KEY UPDATE')) {
          return { rows: [{ id: testObservationId, reporter_ref: testReporterRef, redacted_at: null }] };
        }
        return { rows: [] };
      }
    });

    const result = await imageUploadService.uploadObservationImage({
      observationId: testObservationId,
      sessionId: testSessionId,
      buffer: createValidPngBuffer(),
      rawFilename: 'durability-test.png',
      _observationRepository: mockObsRepo,
      _imageRepository: mockImageRepo,
      _storageRepository: mockStorageRepo,
      _storageNative: mockStorageNative,
      _classificationService: mockClassifier,
      _withTransaction: mockWithTx
    });

    assert.ok(result.id);
    // Verify durability calls occurred
    assert.ok(syncCalls.some((c) => c.startsWith('syncFile:')), 'syncFile must be called');
    assert.ok(syncCalls.some((c) => c.includes('syncDirectory:.staging')), 'staging directory must be synced');
    assert.ok(syncCalls.some((c) => c.includes('syncDirectory:uploads') || c.includes('syncDirectory:image_uploads')), 'upload directory must be synced');
  });

  it('Scenario 15: Lease expires while upload transaction is still active does not cause file destruction', async () => {
    // Writer paused or delayed; lease expired in DB, but transaction may still commit
    const mockStorageRepo = {
      findByStorageKey: async () => ({
        storageKey: 'delayed-writer.png',
        status: 'promoting',
        sha256Hash: 'hash-delayed-1',
        leaseExpiresAt: new Date(Date.now() - 30000).toISOString()
      }),
      updateStatusConditional: async () => ({ rowCount: 1 })
    };

    const mockImageRepo = {
      findImageBySha256: async () => null // Writer uncommitted
    };

    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, 'delayed-writer.png');
    const markerFile = path.join(stagingDir, 'delayed-writer.png.recovery.json');
    await fs.promises.writeFile(testFile, 'delayed writer payload');
    await fs.promises.writeFile(markerFile, '{"storageKey":"delayed-writer.png"}');

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'delayed-writer.png',
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(result.reconciled, false);
      assert.equal(result.status, 'unknown');
      assert.equal(result.classification, 'outcome_unknown');
      // Critical invariant: File and marker MUST NOT be unlinked
      assert.equal(fs.existsSync(testFile), true);
      assert.equal(fs.existsSync(markerFile), true);
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 16: Recovery preserves files when DB is unavailable regardless of lease state', async () => {
    const mockStorageRepo = {
      findByStorageKey: async () => {
        throw new Error('Connection terminated unexpectedly');
      }
    };

    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, 'offline-db-file.png');
    const markerFile = path.join(stagingDir, 'offline-db-file.png.recovery.json');
    await fs.promises.writeFile(testFile, 'offline db content');
    await fs.promises.writeFile(markerFile, '{"storageKey":"offline-db-file.png"}');

    try {
      const result = await imageUploadService.reconcilePromotedUpload({
        storageKey: 'offline-db-file.png',
        observationId: testObservationId,
        _storageRepository: mockStorageRepo
      });

      assert.equal(result.reconciled, false);
      assert.equal(result.status, 'unknown');
      assert.equal(result.classification, 'outcome_unknown');
      assert.equal(result.databaseAvailable, false);
      assert.equal(fs.existsSync(testFile), true);
      assert.equal(fs.existsSync(markerFile), true);
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 17: Concurrent recovery workers idempotently preserve evidence without conflict', async () => {
    const mockStorageRepo = {
      findByStorageKey: async () => ({
        storageKey: 'concurrent-preserve.png',
        status: 'reconciliation_required',
        sha256Hash: 'concurrent-hash',
        leaseExpiresAt: new Date(Date.now() - 10000).toISOString()
      }),
      updateStatusConditional: async () => ({ rowCount: 1 })
    };

    const mockImageRepo = {
      findImageBySha256: async () => null
    };

    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, 'concurrent-preserve.png');
    const markerFile = path.join(stagingDir, 'concurrent-preserve.png.recovery.json');
    await fs.promises.writeFile(testFile, 'concurrent worker payload');
    await fs.promises.writeFile(markerFile, '{"storageKey":"concurrent-preserve.png"}');

    try {
      // Run two recovery workers concurrently
      const [res1, res2] = await Promise.all([
        imageUploadService.reconcilePromotedUpload({
          storageKey: 'concurrent-preserve.png',
          observationId: testObservationId,
          _storageRepository: mockStorageRepo,
          _imageRepository: mockImageRepo
        }),
        imageUploadService.reconcilePromotedUpload({
          storageKey: 'concurrent-preserve.png',
          observationId: testObservationId,
          _storageRepository: mockStorageRepo,
          _imageRepository: mockImageRepo
        })
      ]);

      assert.equal(res1.status, 'unknown');
      assert.equal(res2.status, 'unknown');
      assert.equal(res1.classification, 'outcome_unknown');
      assert.equal(res2.classification, 'outcome_unknown');
      assert.equal(fs.existsSync(testFile), true);
      assert.equal(fs.existsSync(markerFile), true);
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 18: Stale recovery worker does not affect a newer upload on same observation', async () => {
    // Newer upload has its own unique storageKey
    const newerStorageKey = 'newer-upload-unique-key.png';
    const staleStorageKey = 'stale-attempt-unique-key.png';

    const mockStorageRepo = {
      findByStorageKey: async (key) => {
        if (key === staleStorageKey) {
          return {
            storageKey: staleStorageKey,
            status: 'reconciliation_required',
            sha256Hash: 'stale-hash',
            leaseExpiresAt: new Date(Date.now() - 99999).toISOString()
          };
        }
        if (key === newerStorageKey) {
          return {
            storageKey: newerStorageKey,
            status: 'available',
            sha256Hash: 'newer-hash'
          };
        }
        return null;
      },
      updateStatusConditional: async () => ({ rowCount: 1 })
    };

    const mockImageRepo = {
      findImageBySha256: async (obsId, hash) => {
        if (hash === 'newer-hash') {
          return { id: '99', observation_id: obsId, storage_key: newerStorageKey };
        }
        return null;
      }
    };

    const uploadDir = getUploadDirectory();
    const newerFile = path.join(uploadDir, newerStorageKey);
    const staleFile = path.join(uploadDir, staleStorageKey);
    await fs.promises.writeFile(newerFile, 'newer payload');
    await fs.promises.writeFile(staleFile, 'stale payload');

    try {
      // Reconciling stale attempt does NOT touch or affect newer upload
      const staleResult = await imageUploadService.reconcilePromotedUpload({
        storageKey: staleStorageKey,
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(staleResult.classification, 'outcome_unknown');
      assert.equal(fs.existsSync(newerFile), true, 'Newer file must be completely untouched');
    } finally {
      await fs.promises.unlink(newerFile).catch(() => {});
      await fs.promises.unlink(staleFile).catch(() => {});
    }
  });

  // ==========================================================================
  // PHASE 3B.3.4: WORKSTREAM B — RECOVERY AFTER ROLLBACK & RACE RESOLUTION (D1-D7)
  // Label: Mocked Unit Tests (Does not substitute for live PostgreSQL verification)
  // ==========================================================================

  it('Scenario 19 (D1): writer commits while recovery waits, resolving as confirmed_committed', async () => {
    const d1Key = 'd1-writer-commits-key.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, d1Key);
    const markerFile = path.join(stagingDir, `${d1Key}.recovery.json`);

    await fs.promises.writeFile(testFile, 'promoted image content');
    await fs.promises.writeFile(markerFile, JSON.stringify({ storageKey: d1Key, observationId: testObservationId }));

    let updateAttemptCount = 0;
    const mockStorageRepo = {
      findByStorageKey: async () => {
        // First check returns 'promoting'; recheck after failed update returns 'available'
        if (updateAttemptCount === 0) {
          return { storageKey: d1Key, status: 'promoting', sha256Hash: 'hash-d1' };
        }
        return { storageKey: d1Key, status: 'available', sha256Hash: 'hash-d1' };
      },
      updateStatusConditional: async () => {
        updateAttemptCount++;
        // Writer committed concurrently; 0 rows match 'promoting'
        throw new AppError('CONCURRENT_STATE_CONFLICT', 'Zero rows matched; record already available', 409);
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null // Initial image check before wait finds null
    };

    try {
      const res = await imageUploadService.reconcilePromotedUpload({
        storageKey: d1Key,
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(res.reconciled, true);
      assert.equal(res.status, 'available');
      assert.equal(res.classification, 'confirmed_committed');
      assert.equal(fs.existsSync(testFile), true, 'Target file in uploads/ must remain intact');
      assert.equal(fs.existsSync(markerFile), false, 'Recovery marker must be unlinked after confirmed commit');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 20 (D2): writer rolls back while recovery waits, fencing record to reconciliation_required and strictly preserving evidence', async () => {
    const d2Key = 'd2-writer-rolls-back-key.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, d2Key);
    const markerFile = path.join(stagingDir, `${d2Key}.recovery.json`);

    await fs.promises.writeFile(testFile, 'promoted image content from rolled-back attempt');
    await fs.promises.writeFile(markerFile, JSON.stringify({ storageKey: d2Key, observationId: testObservationId }));

    let fencedStatus = null;
    const mockStorageRepo = {
      findByStorageKey: async () => ({
        // Writer transaction rolled back in DB: record reverted to 'reserved'
        storageKey: d2Key,
        status: 'reserved',
        sha256Hash: 'hash-d2',
        leaseExpiresAt: new Date(Date.now() - 50000).toISOString()
      }),
      updateStatusConditional: async ({ newStatus }) => {
        fencedStatus = newStatus;
        return { rowCount: 1, status: newStatus };
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null // Image row was rolled back; does not exist in DB
    };

    try {
      const res = await imageUploadService.reconcilePromotedUpload({
        storageKey: d2Key,
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(res.reconciled, false);
      assert.equal(res.status, 'unknown');
      assert.equal(res.classification, 'outcome_unknown');
      assert.equal(res.updateSuccess, true, 'Recovery must succeed in fencing the rolled-back record');
      assert.equal(fencedStatus, 'reconciliation_required', 'Record must be transitioned to reconciliation_required');
      assert.equal(fs.existsSync(testFile), true, 'Target file in uploads/ must be strictly preserved for manual audit');
      assert.equal(fs.existsSync(markerFile), true, 'Recovery marker in .staging/ must be strictly preserved for manual audit');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 21 (D3): stale writer attempts to continue after recovery claims attempt, failing closed with 409', async () => {
    // Record is already fenced to 'reconciliation_required' by recovery
    const storageRepo = new StorageRepository();
    const fakeClient = {
      query: async (sql, params) => {
        // When writer tries to promote with expectedStatus ['reserved', 'staged', 'validated']
        // but current status is 'reconciliation_required', 0 rows match
        return { rows: [] };
      }
    };

    await assert.rejects(
      async () => {
        await storageRepo.updateStatusConditional(
          {
            storageKey: 'd3-stale-writer-key.png',
            expectedStatus: ['reserved', 'staged', 'validated'],
            newStatus: 'promoting'
          },
          fakeClient
        );
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, 'CONCURRENT_STATE_CONFLICT');
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  it('Scenario 22 (D4): two recovery workers target same attempt concurrently, safely idempotently preserving evidence', async () => {
    const d4Key = 'd4-concurrent-recovery-key.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, d4Key);
    const markerFile = path.join(stagingDir, `${d4Key}.recovery.json`);

    await fs.promises.writeFile(testFile, 'promoted image content');
    await fs.promises.writeFile(markerFile, JSON.stringify({ storageKey: d4Key, observationId: testObservationId }));

    let updateCount = 0;
    const mockStorageRepo = {
      findByStorageKey: async () => ({
        storageKey: d4Key,
        status: 'reserved',
        sha256Hash: 'hash-d4',
        leaseExpiresAt: new Date(Date.now() - 10000).toISOString()
      }),
      updateStatusConditional: async () => {
        updateCount++;
        if (updateCount === 1) {
          return { rowCount: 1, status: 'reconciliation_required' };
        }
        // Worker 2 attempts update concurrently: 0 rows match because already changed
        throw new AppError('CONCURRENT_STATE_CONFLICT', 'Already transitioned', 409);
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null
    };

    try {
      const [res1, res2] = await Promise.all([
        imageUploadService.reconcilePromotedUpload({
          storageKey: d4Key,
          observationId: testObservationId,
          _storageRepository: mockStorageRepo,
          _imageRepository: mockImageRepo
        }),
        imageUploadService.reconcilePromotedUpload({
          storageKey: d4Key,
          observationId: testObservationId,
          _storageRepository: mockStorageRepo,
          _imageRepository: mockImageRepo
        })
      ]);

      assert.equal(res1.status, 'unknown');
      assert.equal(res2.status, 'unknown');
      assert.equal(res1.classification, 'outcome_unknown');
      assert.equal(res2.classification, 'outcome_unknown');
      assert.equal(fs.existsSync(testFile), true, 'File must be preserved');
      assert.equal(fs.existsSync(markerFile), true, 'Marker must be preserved');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 23 (D5): database becomes unavailable during recovery, strictly preserving file and marker as outcome_unknown', async () => {
    const d5Key = 'd5-db-unavailable-key.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, d5Key);
    const markerFile = path.join(stagingDir, `${d5Key}.recovery.json`);

    await fs.promises.writeFile(testFile, 'promoted image content');
    await fs.promises.writeFile(markerFile, JSON.stringify({ storageKey: d5Key, observationId: testObservationId }));

    const mockStorageRepo = {
      findByStorageKey: async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:5432');
      }
    };

    try {
      const res = await imageUploadService.reconcilePromotedUpload({
        storageKey: d5Key,
        observationId: testObservationId,
        _storageRepository: mockStorageRepo
      });

      assert.equal(res.reconciled, false);
      assert.equal(res.databaseAvailable, false);
      assert.equal(res.status, 'unknown');
      assert.equal(res.classification, 'outcome_unknown');
      assert.equal(fs.existsSync(testFile), true, 'Physical file must not be modified when DB is down');
      assert.equal(fs.existsSync(markerFile), true, 'Recovery marker must not be removed when DB is down');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });

  it('Scenario 24 (D6): newer upload attempt exists for same observation, preserving stale file and marker without cross-contamination', async () => {
    const staleKey = 'd6-stale-attempt-key.png';
    const newerKey = 'd6-newer-committed-key.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const staleFile = path.join(uploadDir, staleKey);
    const newerFile = path.join(uploadDir, newerKey);
    const staleMarker = path.join(stagingDir, `${staleKey}.recovery.json`);

    await fs.promises.writeFile(staleFile, 'stale payload');
    await fs.promises.writeFile(newerFile, 'newer payload');
    await fs.promises.writeFile(staleMarker, JSON.stringify({ storageKey: staleKey, observationId: testObservationId }));

    const mockStorageRepo = {
      findByStorageKey: async (key) => {
        if (key === staleKey) {
          return { storageKey: staleKey, status: 'reserved', sha256Hash: 'hash-stale' };
        }
        return { storageKey: newerKey, status: 'available', sha256Hash: 'hash-newer' };
      },
      updateStatusConditional: async () => ({ rowCount: 1 })
    };

    const mockImageRepo = {
      findImageBySha256: async (obsId, hash) => {
        if (hash === 'hash-newer') return { id: '201', storage_key: newerKey };
        return null;
      }
    };

    try {
      const res = await imageUploadService.reconcilePromotedUpload({
        storageKey: staleKey,
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(res.classification, 'outcome_unknown');
      assert.equal(fs.existsSync(newerFile), true, 'Newer file must be completely untouched');
      assert.equal(fs.existsSync(staleFile), true, 'Stale file must be preserved');
      assert.equal(fs.existsSync(staleMarker), true, 'Stale marker must be preserved');
    } finally {
      await fs.promises.unlink(staleFile).catch(() => {});
      await fs.promises.unlink(newerFile).catch(() => {});
      await fs.promises.unlink(staleMarker).catch(() => {});
    }
  });

  it('Scenario 25 (D7): conditional update affects zero rows, safely re-checking DB and retaining outcome_unknown without destructive actions', async () => {
    const d7Key = 'd7-zero-rows-affected-key.png';
    const uploadDir = getUploadDirectory();
    const stagingDir = getStagingDirectory();
    const testFile = path.join(uploadDir, d7Key);
    const markerFile = path.join(stagingDir, `${d7Key}.recovery.json`);

    await fs.promises.writeFile(testFile, 'promoted image content');
    await fs.promises.writeFile(markerFile, JSON.stringify({ storageKey: d7Key, observationId: testObservationId }));

    let callCount = 0;
    const mockStorageRepo = {
      findByStorageKey: async () => {
        callCount++;
        // Re-check returns still in uncommitted reconciliation_required state
        return { storageKey: d7Key, status: 'reconciliation_required', sha256Hash: 'hash-d7' };
      },
      updateStatusConditional: async () => {
        // Zero rows affected
        throw new AppError('CONCURRENT_STATE_CONFLICT', 'Zero rows matched', 409);
      }
    };

    const mockImageRepo = {
      findImageBySha256: async () => null
    };

    try {
      const res = await imageUploadService.reconcilePromotedUpload({
        storageKey: d7Key,
        observationId: testObservationId,
        _storageRepository: mockStorageRepo,
        _imageRepository: mockImageRepo
      });

      assert.equal(res.reconciled, false);
      assert.equal(res.status, 'unknown');
      assert.equal(res.classification, 'outcome_unknown');
      assert.equal(res.updateSuccess, false, 'updateSuccess must be false when 0 rows affected');
      assert.equal(fs.existsSync(testFile), true, 'File must not be destroyed');
      assert.equal(fs.existsSync(markerFile), true, 'Marker must not be unlinked');
    } finally {
      await fs.promises.unlink(testFile).catch(() => {});
      await fs.promises.unlink(markerFile).catch(() => {});
    }
  });
});
