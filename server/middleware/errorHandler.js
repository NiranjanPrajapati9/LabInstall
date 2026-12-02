export class ApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function apiNotFoundHandler(req, res) {
  res.status(404).json({
    error: 'Not Found',
    message: `API endpoint ${req.method} ${req.originalUrl} does not exist.`
  });
}

export function errorHandler(err, req, res, _next) {
  const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
  const isServerError = statusCode >= 500;
  const message = isServerError
    ? 'An internal server error occurred.'
    : err.message || 'Request could not be processed.';

  if (isServerError && process.env.NODE_ENV !== 'test') {
    console.error('[LabInstall Server Error]', err);
  }

  if (req.path.startsWith('/api')) {
    return res.status(statusCode).json({
      error: statusCode === 400 ? 'Bad Request' : statusCode === 404 ? 'Not Found' : 'Server Error',
      message
    });
  }

  res.status(statusCode).type('text/plain').send(message);
}
