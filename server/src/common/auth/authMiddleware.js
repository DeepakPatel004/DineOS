import { z } from 'zod';
import { forbidden, notFound, unauthorized } from '../errors/AppError.js';
import { verifyAccessToken } from './jwt.js';

const uuidSchema = z.string().uuid();
const AUTH_USER_CACHE_TTL_MS = 5_000;
const authUserCache = new Map();

export function invalidateAuthCache(userId = null) {
  if (!userId) {
    authUserCache.clear();
    return;
  }
  for (const key of authUserCache.keys()) {
    if (key.startsWith(`${userId}:`)) {
      authUserCache.delete(key);
    }
  }
}

export function computeInitials(fullName) {
  const clean = (fullName || '').replace(/\(.*?\)/g, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Verifies Bearer JWT and re-validates live user status, role, and outlet assignments from PostgreSQL.
 */
export function authenticate({ env, dbPool }) {
  return async (req, _res, next) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw unauthorized('Missing or invalid Authorization header.', 'UNAUTHORIZED');
      }

      const token = authHeader.slice(7).trim();
      if (!token) {
        throw unauthorized('Missing authentication token.', 'UNAUTHORIZED');
      }

      let claims;
      try {
        claims = verifyAccessToken(token, { secret: env.jwtSecret });
      } catch {
        throw unauthorized('Invalid or expired authentication token.', 'INVALID_TOKEN');
      }

      if (!claims?.sub || !uuidSchema.safeParse(claims.sub).success) {
        throw unauthorized('Invalid token subject.', 'INVALID_TOKEN');
      }

      const useCache = !env?.isTest;
      const cacheKey = `${claims.sub}:${claims.impersonatedBy || ''}`;
      if (useCache) {
        const cached = authUserCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          req.user = cached.user;
          return next();
        }
      }

      const { rows } = await dbPool.query(
        `SELECT
           u.id,
           u.brand_id,
           u.email,
           u.full_name,
           u.role,
           u.is_active,
           (u.pin_hash IS NOT NULL) AS has_pin,
           u.pin_changed_by_user,
           COALESCE(
             (SELECT ARRAY_AGG(uo.outlet_id)
              FROM user_outlet uo
              JOIN outlet o ON o.id = uo.outlet_id AND o.is_active = TRUE
              WHERE uo.user_id = u.id),
             ARRAY[]::uuid[]
           ) AS assigned_outlet_ids,
           CASE
             WHEN u.role IN ('BRAND_ADMIN', 'SUPER_ADMIN') THEN COALESCE(
               (SELECT ARRAY_AGG(o.id)
                FROM outlet o
                WHERE o.brand_id = u.brand_id AND o.is_active = TRUE),
               ARRAY[]::uuid[]
             )
             ELSE ARRAY[]::uuid[]
           END AS brand_outlet_ids
         FROM app_user u
         WHERE u.id = $1`,
        [claims.sub]
      );

      if (rows.length === 0) {
        throw unauthorized('User account no longer exists.', 'UNAUTHORIZED');
      }

      const userRow = rows[0];
      if (!userRow.is_active) {
        throw unauthorized('User account is inactive.', 'USER_INACTIVE');
      }

      let superAdminSession = null;
      if (claims.impersonatedBy && uuidSchema.safeParse(claims.impersonatedBy).success) {
        const { rows: saRows } = await dbPool.query(
          `SELECT id, email, full_name
           FROM app_user
           WHERE id = $1
             AND brand_id = $2
             AND role = 'SUPER_ADMIN'
             AND is_active = TRUE`,
          [claims.impersonatedBy, userRow.brand_id]
        );
        if (saRows.length === 0) {
          throw unauthorized('Impersonating super admin session is no longer valid.', 'INVALID_TOKEN');
        }
        superAdminSession = {
          id: saRows[0].id,
          email: saRows[0].email,
          fullName: saRows[0].full_name,
        };
      }

      const accessibleOutletIds =
        userRow.role === 'BRAND_ADMIN' || userRow.role === 'SUPER_ADMIN'
          ? userRow.brand_outlet_ids || []
          : userRow.assigned_outlet_ids || [];

      req.user = {
        id: userRow.id,
        brandId: userRow.brand_id,
        email: userRow.email,
        fullName: userRow.full_name,
        initials: computeInitials(userRow.full_name),
        role: userRow.role,
        assignedOutletIds: userRow.assigned_outlet_ids || [],
        accessibleOutletIds,
        hasPin: Boolean(userRow.has_pin),
        pinChangedByUser: Boolean(userRow.pin_changed_by_user),
        superAdminSession,
      };

      if (useCache) {
        if (authUserCache.size > 200) {
          authUserCache.clear();
        }
        authUserCache.set(cacheKey, {
          user: req.user,
          expiresAt: Date.now() + AUTH_USER_CACHE_TTL_MS,
        });
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Enforces role-based authorization (checked before outlet resource checks).
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized('Authentication required.'));
    }
    const isPermitted =
      allowedRoles.includes(req.user.role) ||
      (req.user.role === 'SUPER_ADMIN' && allowedRoles.includes('BRAND_ADMIN'));
    if (!isPermitted) {
      return next(forbidden('You do not have permission to perform this action.'));
    }
    return next();
  };
}

/**
 * Enforces server-side outlet isolation.
 * Returns 404 when a user requests an outlet they are not assigned to, preventing existence leakage.
 */
export function requireOutletAccess({ paramName = 'outletId', source = 'params' } = {}) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized('Authentication required.'));
    }

    const rawOutletId = req[source]?.[paramName];
    if (!rawOutletId || !uuidSchema.safeParse(rawOutletId).success) {
      return next(notFound('Outlet not found.'));
    }

    if (!req.user.accessibleOutletIds.includes(rawOutletId)) {
      return next(notFound('Outlet not found.'));
    }

    req.outletId = rawOutletId;
    return next();
  };
}
