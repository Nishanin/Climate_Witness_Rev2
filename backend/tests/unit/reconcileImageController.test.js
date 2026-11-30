import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { imageController } from '../../src/controllers/imageController.js';
import { capabilityService } from '../../src/services/capabilityService.js';
import { AppError } from '../../src/middleware/errorHandler.js';

describe('Reconcile Image Controller Unit Tests', () => {
  it('Scenario 1: reconcileImage extracts capability token from X-Attachment-Capability header', async () => {
    let reconciledArgs = null;
    const originalReconcile = capabilityService.reconcileAttachment;

    capabilityService.reconcileAttachment = async (args) => {
      reconciledArgs = args;
      return {
        reconciled: true,
        observationId: args.observationId,
        storageKey: 'test-key.jpg',
        status: 'available',
        idempotentReplay: false
      };
    };

    try {
      const req = {
        params: { id: '456' },
        headers: {
          'x-attachment-capability': 'raw-secret-token-hex',
          'x-capability-id': 'cap-uuid-1',
          'x-session-id': 'session-uuid-123',
          'idempotency-key': 'idemp-key-999'
        },
        body: {
          storageKey: 'test-key.jpg',
          metadata: { notes: 'Offline attached image' }
        }
      };

      let statusSent = null;
      let jsonSent = null;

      const res = {
        status(code) {
          statusSent = code;
          return this;
        },
        json(payload) {
          jsonSent = payload;
          return this;
        }
      };

      await imageController.reconcileImage(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusSent, 200);
      assert.ok(jsonSent && jsonSent.data);
      assert.equal(jsonSent.data.reconciled, true);
      assert.equal(reconciledArgs.observationId, '456');
      assert.equal(reconciledArgs.rawToken, 'raw-secret-token-hex');
      assert.equal(reconciledArgs.capabilityId, 'cap-uuid-1');
      assert.equal(reconciledArgs.storageKey, 'test-key.jpg');
      assert.equal(reconciledArgs.idempotencyKey, 'idemp-key-999');
    } finally {
      capabilityService.reconcileAttachment = originalReconcile;
    }
  });

  it('Scenario 2: reconcileImage rejects with 400 if capability token is sent in request body', async () => {
    const req = {
      params: { id: '456' },
      headers: {},
      body: {
        capabilityToken: 'raw-secret-token-in-body'
      }
    };

    let caughtErr = null;
    const res = {
      status() { return this; },
      json() { return this; }
    };

    await imageController.reconcileImage(req, res, (err) => {
      caughtErr = err;
    });

    assert.ok(caughtErr instanceof AppError);
    assert.equal(caughtErr.code, 'INSECURE_CAPABILITY_TRANSPORT');
    assert.equal(caughtErr.statusCode, 400);
  });

  it('Scenario 3: reconcileImage rejects with 400 if capability token is missing entirely', async () => {
    const req = {
      params: { id: '456' },
      headers: {},
      body: {}
    };

    let caughtErr = null;
    const res = {
      status() { return this; },
      json() { return this; }
    };

    await imageController.reconcileImage(req, res, (err) => {
      caughtErr = err;
    });

    assert.ok(caughtErr instanceof AppError);
    assert.equal(caughtErr.code, 'MISSING_CAPABILITY_TOKEN');
    assert.equal(caughtErr.statusCode, 400);
  });

  it('Scenario 4: reconcileImage succeeds when client omits storageKey from body', async () => {
    let capturedArgs = null;
    const originalReconcile = capabilityService.reconcileAttachment;

    capabilityService.reconcileAttachment = async (args) => {
      capturedArgs = args;
      return {
        reconciled: true,
        observationId: args.observationId,
        storageKey: 'server-derived-key.jpg',
        status: 'available'
      };
    };

    try {
      const req = {
        params: { id: '456' },
        headers: {
          'x-attachment-capability': 'raw-secret-token-hex'
        },
        body: {
          // storageKey is omitted by client!
          metadata: { note: 'reconcile without client key assertion' }
        }
      };

      let statusSent = null;
      let jsonSent = null;
      const res = {
        status(code) { statusSent = code; return this; },
        json(payload) { jsonSent = payload; return this; }
      };

      await imageController.reconcileImage(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusSent, 200);
      assert.equal(jsonSent.data.storageKey, 'server-derived-key.jpg');
      assert.equal(capturedArgs.storageKey, null);
    } finally {
      capabilityService.reconcileAttachment = originalReconcile;
    }
  });

  it('Scenario 5: reconcileImage fails with 403 when client provides mismatched storageKey assertion', async () => {
    const originalReconcile = capabilityService.reconcileAttachment;

    capabilityService.reconcileAttachment = async () => {
      throw new AppError('CAPABILITY_STORAGE_MISMATCH', 'Capability is not bound to this storage key', 403);
    };

    try {
      const req = {
        params: { id: '456' },
        headers: {
          'x-attachment-capability': 'raw-secret-token-hex'
        },
        body: {
          storageKey: 'wrong-attacker-key.jpg'
        }
      };

      let caughtErr = null;
      const res = {
        status() { return this; },
        json() { return this; }
      };

      await imageController.reconcileImage(req, res, (err) => {
        caughtErr = err;
      });

      assert.ok(caughtErr instanceof AppError);
      assert.equal(caughtErr.code, 'CAPABILITY_STORAGE_MISMATCH');
      assert.equal(caughtErr.statusCode, 403);
    } finally {
      capabilityService.reconcileAttachment = originalReconcile;
    }
  });
});
