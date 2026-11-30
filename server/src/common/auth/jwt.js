import jwt from 'jsonwebtoken';

export function signAccessToken(payload, { secret, expiresIn }) {
  return jwt.sign(payload, secret, {
    expiresIn,
    issuer: 'dineos-api',
  });
}

export function verifyAccessToken(token, { secret }) {
  return jwt.verify(token, secret, {
    issuer: 'dineos-api',
  });
}
