/**
 * Typed error hierarchy.
 *
 * Services throw these; one middleware maps them to HTTP. That separation is
 * what lets a service be called from a cron job or a queue worker without
 * dragging Express along.
 *
 * Every error carries a stable machine-readable `code`. Clients branch on the
 * code, never on the message — messages are for humans and will be reworded and
 * translated; codes are an API contract.
 */

export type ErrorDetails = Record<string, unknown>;

export abstract class AppError extends Error {
  abstract readonly statusCode: number;
  abstract readonly code: string;
  /** Safe to show a user. Non-operational errors are masked by the handler. */
  readonly isOperational = true;
  readonly details?: ErrorDetails;

  constructor(message: string, details?: ErrorDetails) {
    super(message);
    this.name = new.target.name;
    this.details = details;
    Error.captureStackTrace?.(this, new.target);
  }
}

export class BadRequestError extends AppError {
  readonly statusCode = 400;
  readonly code = "BAD_REQUEST";
}

export class ValidationError extends AppError {
  readonly statusCode = 422;
  readonly code = "VALIDATION_FAILED";
}

export class UnauthorizedError extends AppError {
  readonly statusCode = 401;
  readonly code = "UNAUTHORIZED";
  constructor(message = "Authentication required", details?: ErrorDetails) {
    super(message, details);
  }
}

export class ForbiddenError extends AppError {
  readonly statusCode = 403;
  readonly code = "FORBIDDEN";
  constructor(message = "You do not have permission to perform this action", details?: ErrorDetails) {
    super(message, details);
  }
}

export class NotFoundError extends AppError {
  readonly statusCode = 404;
  readonly code = "NOT_FOUND";
  constructor(resource = "Resource", details?: ErrorDetails) {
    super(`${resource} not found`, details);
  }
}

export class ConflictError extends AppError {
  readonly statusCode = 409;
  readonly code = "CONFLICT";
}

export class TooManyRequestsError extends AppError {
  readonly statusCode = 429;
  readonly code = "RATE_LIMITED";
  constructor(message = "Too many requests", details?: ErrorDetails) {
    super(message, details);
  }
}

/* ── Domain-specific errors ─────────────────────────────────────────────────
   These exist because the client needs to *do something different* for each:
   show a stock warning, open a credit-approval flow, retry a write. A generic
   ConflictError would force the client to string-match the message. */

export class InsufficientStockError extends AppError {
  readonly statusCode = 409;
  readonly code = "INSUFFICIENT_STOCK";
  constructor(
    details: { variantId: string; sku?: string; requested: string; available: string },
  ) {
    super(
      `Insufficient stock for ${details.sku ?? details.variantId}: requested ${details.requested}, available ${details.available}`,
      details,
    );
  }
}

export class CreditLimitExceededError extends AppError {
  readonly statusCode = 409;
  readonly code = "CREDIT_LIMIT_EXCEEDED";
  constructor(details: { creditLimit: number; outstanding: number; orderTotal: number }) {
    super("This order exceeds the customer's available credit limit", details);
  }
}

/** Raised when the optimistic `version` check on a stock row fails. Retryable. */
export class ConcurrencyError extends AppError {
  readonly statusCode = 409;
  readonly code = "CONCURRENT_MODIFICATION";
  constructor(message = "The record was modified by another request. Please retry.") {
    super(message);
  }
}

export class InvalidStateTransitionError extends AppError {
  readonly statusCode = 409;
  readonly code = "INVALID_STATE_TRANSITION";
  constructor(details: { entity: string; from: string; to: string }) {
    super(`Cannot move ${details.entity} from ${details.from} to ${details.to}`, details);
  }
}

export class PaymentError extends AppError {
  readonly statusCode = 402;
  readonly code = "PAYMENT_FAILED";
}

export class PlanLimitExceededError extends AppError {
  readonly statusCode = 402;
  readonly code = "PLAN_LIMIT_EXCEEDED";
  constructor(details: { limit: string; current: number; max: number }) {
    super(`Your plan's ${details.limit} limit has been reached`, details);
  }
}
