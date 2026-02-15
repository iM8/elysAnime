function createHttpError(status, message, detail = null) {
  const error = new Error(message)
  error.status = status
  if (detail !== null && detail !== undefined) {
    error.detail = detail
  }
  return error
}

module.exports = {
  createHttpError,
}
