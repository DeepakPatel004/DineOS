import { ZodError } from 'zod';
import { AppError } from './AppError.js';

const PG_GUARD_PREFIX_MAP = {
  OVERPAYMENT: { status: 409, code: 'OVERPAYMENT' },
  BILL_FROZEN: { status: 409, code: 'BILL_FROZEN' },
  ORDER_CLOSED: { status: 409, code: 'ORDER_CLOSED' },
  ORDER_INVALID_STATE: { status: 409, code: 'ORDER_INVALID_STATE' },
  KOT_INVALID_STATE: { status: 409, code: 'KOT_INVALID_STATE' },
  INSUFFICIENT_STOCK: { status: 409, code: 'INSUFFICIENT_STOCK' },
  ITEM_UNAVAILABLE: { status: 409, code: 'ITEM_UNAVAILABLE' },
  TABLE_OCCUPIED: { status: 409, code: 'TABLE_OCCUPIED' },
  CLOSURE_BLOCKED: { status: 409, code: 'CLOSURE_BLOCKED' },
};

function mapPostgresError(err) {
  if (!err || typeof err !== 'object' || !err.code) {
    return null;
  }

  // Trigger-raised custom error messages formatted as "CODE: human message"
  if (err.code === 'P0001' && typeof err.message === 'string') {
    const colonIdx = err.message.indexOf(':');
    if (colonIdx > 0) {
      const prefix = err.message.slice(0, colonIdx).trim();
      const mapped = PG_GUARD_PREFIX_MAP[prefix];
      if (mapped) {
        return {
          status: mapped.status,
          code: mapped.code,
          message: err.message.slice(colonIdx + 1).trim(),
        };
      }
    }
  }

  if (err.code === '23505') {
    return {
      status: 409,
      code: 'CONFLICT',
      message: 'A conflicting record already exists.',
    };
  }

  if (err.code === '23503') {
    return {
      status: 400,
      code: 'INVALID_REFERENCE',
      message: 'Referenced record does not exist or cannot be linked.',
    };
  }

  if (err.code === '23514' || err.code === '22P02') {
    return {
      status: 400,
      code: 'CONSTRAINT_VIOLATION',
      message: 'Submitted values violate data integrity constraints.',
    };
  }

  return null;
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found.`,
    },
  });
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    const payload = {
      success: false,
      error: {
        code: err.code,
        message: err.message,
      },
    };
    if (err.details !== undefined) {
      payload.error.details = err.details;
    }
    return res.status(err.statusCode).json(payload);
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      },
    });
  }

  const pgMapped = mapPostgresError(err);
  if (pgMapped) {
    return res.status(pgMapped.status).json({
      success: false,
      error: {
        code: pgMapped.code,
        message: pgMapped.message,
      },
    });
  }

  // Log unexpected errors server-side without returning sensitive details to clients
  console.error('[ERROR]', {
    method: req.method,
    path: req.originalUrl,
    message: err?.message || 'Unknown error',
  });

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred.',
    },
  });
}
