/**
 * Centralized 404 Not Found middleware.
 * Returns consistent JSON response with requestId.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export function notFound(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Cannot ${req.method} ${req.originalUrl || req.url}`,
      requestId: req.id
    }
  });
}

export default notFound;
