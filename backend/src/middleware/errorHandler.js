import { ZodError } from 'zod';
import { env } from '../config/env.js';

/**
 * Custom application error with HTTP status and machine-readable code.
 */
export class AppError extends Error {
  /**
   * @param {string} code Machine-readable error code (e.g. VALIDATION_ERROR)
   * @param {string} message Human-readable error message
   * @param {number} [statusCode=500] HTTP status code
   * @param {Record<string, unknown>} [details] Additional safe error context
   */
  constructor(code, message, statusCode = 500, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Centralized error-handling middleware.
 * Formats all errors as uniform JSON without exposing internal stack traces or secrets.
 *
 * @param {any} err
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} _next
 */
export function errorHandler(err, req, res, _next) {
  const requestId = req.id;

  // Handle known operational AppError
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        requestId,
        ...(err.details ? { details: err.details } : {})
      }
    });
  }

  // Handle Zod schema validation errors
  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));

    const failureSummary = details.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join('; ');
    console.warn(`[VALIDATION_ERROR] reqId=${requestId || 'unknown'}: ${failureSummary}`);

    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: failureSummary ? `Validation failed: ${failureSummary}` : 'Invalid request payload or parameters',
        requestId,
        details
      }
    });
  }

  // Handle JSON parsing syntax errors (e.g. malformed body)
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({
      error: {
        code: 'MALFORMED_JSON',
        message: 'Request body contains invalid JSON syntax',
        requestId
      }
    });
  }

  // Handle payload too large
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size limit (1MB)',
        requestId
      }
    });
  }

  // Handle database / SQL driver errors - never leak internal SQL, table names, or credentials
  const isDatabaseError = Boolean(
    err.severity ||
    (typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) ||
    err.routine ||
    err.name === 'DatabaseError'
  );

  if (isDatabaseError) {
    console.error(`[Database Error] reqId=${requestId}:`, err.message);
    return res.status(500).json({
      error: {
        code: 'DATABASE_ERROR',
        message: 'A database error occurred. Internal details have been omitted for security.',
        requestId
      }
    });
  }

  // Log unhandled unexpected errors on the server side
  console.error(`[Unhandled Server Error] reqId=${requestId}:`, err.stack || err.message);

  // Return generic error to client (never leak stack trace or internal SQL details in production)
  const isDev = env.NODE_ENV === 'development';
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isDev ? err.message : 'An unexpected error occurred.',
      requestId
    }
  });
}

export default errorHandler;
