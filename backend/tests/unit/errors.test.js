import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { AppError, errorHandler } from '../../src/middleware/errorHandler.js';
import { notFound } from '../../src/middleware/notFound.js';

describe('Error Handling Middleware (errorHandler.js & notFound.js)', () => {
  function createMockContext() {
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.body = data;
        return this;
      }
    };
    const req = {
      id: 'test-req-1234',
      method: 'GET',
      originalUrl: '/api/v1/test'
    };
    return { req, res };
  }

  it('should handle AppError with correct status code and message', () => {
    const { req, res } = createMockContext();
    const err = new AppError('RESOURCE_NOT_FOUND', 'Item not found', 404, { id: '42' });

    errorHandler(err, req, res, () => {});

    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, {
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: 'Item not found',
        requestId: 'test-req-1234',
        details: { id: '42' }
      }
    });
  });

  it('should format ZodError into VALIDATION_ERROR with 400 status', () => {
    const { req, res } = createMockContext();
    const schema = z.object({ count: z.number().int() });
    const parseResult = schema.safeParse({ count: 'not-a-number' });

    assert.equal(parseResult.success, false);
    errorHandler(parseResult.error, req, res, () => {});

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.equal(res.body.error.requestId, 'test-req-1234');
    assert.ok(Array.isArray(res.body.error.details));
    assert.equal(res.body.error.details[0].path, 'count');
  });

  it('should handle malformed JSON syntax errors with 400 status', () => {
    const { req, res } = createMockContext();
    const err = new SyntaxError('Unexpected token in JSON at position 0');
    err.body = '{ malformed';

    errorHandler(err, req, res, () => {});

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error.code, 'MALFORMED_JSON');
    assert.equal(res.body.error.requestId, 'test-req-1234');
  });

  it('should handle payload too large with 413 status', () => {
    const { req, res } = createMockContext();
    const err = new Error('request entity too large');
    err.type = 'entity.too.large';

    errorHandler(err, req, res, () => {});

    assert.equal(res.statusCode, 413);
    assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
    assert.equal(res.body.error.requestId, 'test-req-1234');
  });

  it('should handle 404 not found route with uniform error shape', () => {
    const { req, res } = createMockContext();
    notFound(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(res.body.error.message, 'Cannot GET /api/v1/test');
    assert.equal(res.body.error.requestId, 'test-req-1234');
  });

  it('should handle database driver errors without leaking SQL or schema details', () => {
    const { req, res } = createMockContext();
    const dbErr = new Error('relation "secret_table" does not exist at character 15: SELECT * FROM secret_table');
    dbErr.severity = 'ERROR';
    dbErr.code = '42P01';
    dbErr.routine = 'parserOpenTable';

    errorHandler(dbErr, req, res, () => {});

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error.code, 'DATABASE_ERROR');
    assert.equal(
      res.body.error.message,
      'A database error occurred. Internal details have been omitted for security.'
    );
    assert.equal(res.body.error.requestId, 'test-req-1234');

    // Confirm that internal table name and raw SQL were NOT leaked to the client
    const jsonStr = JSON.stringify(res.body);
    assert.equal(jsonStr.includes('secret_table'), false);
    assert.equal(jsonStr.includes('SELECT'), false);
  });
});
