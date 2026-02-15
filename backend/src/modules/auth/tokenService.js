const crypto = require('crypto')
const jwt = require('jsonwebtoken')

const ACCESS_TOKEN_COOKIE = 'af_access_token'
const REFRESH_TOKEN_COOKIE = 'af_refresh_token'

function getAccessSecret() {
  return process.env.JWT_ACCESS_SECRET || 'elysanime-access-secret-change-me'
}

function getRefreshSecret() {
  return process.env.JWT_REFRESH_SECRET || 'elysanime-refresh-secret-change-me'
}

function signAccessToken(payload) {
  return jwt.sign(payload, getAccessSecret(), {
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  })
}

function signRefreshToken(payload) {
  return jwt.sign(payload, getRefreshSecret(), {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  })
}

function verifyAccessToken(token) {
  return jwt.verify(token, getAccessSecret())
}

function verifyRefreshToken(token) {
  return jwt.verify(token, getRefreshSecret())
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex')
}

function parseTtlMs(value, fallbackMs) {
  if (!value) return fallbackMs

  if (/^\d+$/.test(String(value))) {
    return Number(value)
  }

  const match = String(value).trim().match(/^(\d+)\s*([smhd])$/i)
  if (!match) return fallbackMs

  const amount = Number(match[1])
  const unit = match[2].toLowerCase()

  if (unit === 's') return amount * 1000
  if (unit === 'm') return amount * 60 * 1000
  if (unit === 'h') return amount * 60 * 60 * 1000
  if (unit === 'd') return amount * 24 * 60 * 60 * 1000
  return fallbackMs
}

function buildAccessCookieOptions() {
  const maxAge = parseTtlMs(process.env.JWT_ACCESS_EXPIRES_IN || '15m', 15 * 60 * 1000)
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge,
    path: '/',
  }
}

function buildRefreshCookieOptions() {
  const maxAge = parseTtlMs(process.env.JWT_REFRESH_EXPIRES_IN || '30d', 30 * 24 * 60 * 60 * 1000)
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge,
    path: '/',
  }
}

module.exports = {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
  buildAccessCookieOptions,
  buildRefreshCookieOptions,
}
