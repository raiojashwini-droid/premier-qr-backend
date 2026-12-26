export function notFoundHandler(_req, res) {
  res.status(404).json({
    success: false,
    message: 'API endpoint not found.',
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON request body.',
    });
  }

  console.error('[API Error]', err?.message || err);

  const statusCode = err?.statusCode && Number.isInteger(err.statusCode)
    ? err.statusCode
    : 500;

  return res.status(statusCode).json({
    success: false,
    message:
      statusCode >= 500
        ? 'An unexpected server error occurred. Please try again later.'
        : err.message || 'Request failed.',
  });
}
