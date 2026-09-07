export interface ApiErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
  requestId?: string;
}

export interface ValidationIssue {
  field: string;
  message: string;
  code: string;
}

/**
 * Mirrors the API's error envelope. Callers branch on `code` — a stable
 * contract — never on `message`, which is human-facing and will be reworded.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Field-level issues from a 422, shaped for React Hook Form. */
  get issues(): ValidationIssue[] {
    const d = this.details as { issues?: ValidationIssue[] } | undefined;
    return d?.issues ?? [];
  }

  get isValidation(): boolean {
    return this.code === "VALIDATION_FAILED";
  }

  /** A retry might succeed; a 4xx almost never will. */
  get isRetryable(): boolean {
    return this.status >= 500 || this.status === 429;
  }
}

/**
 * Copy shown to users. The API's messages are already user-appropriate for
 * expected outcomes, but a few codes deserve wording that suggests the next
 * action rather than restating the problem.
 */
const FRIENDLY: Record<string, string> = {
  INSUFFICIENT_STOCK: "There isn't enough stock left for that quantity. Try reducing it.",
  CREDIT_LIMIT_EXCEEDED: "This order exceeds your available credit. Contact the store to increase your limit.",
  CONCURRENT_MODIFICATION: "Someone else just changed this. Please try again.",
  RATE_LIMITED: "Too many attempts. Please wait a moment and try again.",
  INTERNAL_ERROR: "Something went wrong on our side. Please try again.",
  UNAUTHORIZED: "Please sign in to continue.",
};

export function userMessage(err: unknown): string {
  if (err instanceof ApiError) return FRIENDLY[err.code] ?? err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong.";
}
