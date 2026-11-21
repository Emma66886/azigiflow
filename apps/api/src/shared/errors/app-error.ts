export interface FieldIssue {
  field: string;
  message: string;
}

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: FieldIssue[],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const unauthorized = (message = 'Please sign in to continue.') =>
  new AppError(401, 'unauthorized', message);

export const forbidden = (message = 'You do not have permission to do that.') =>
  new AppError(403, 'forbidden', message);

/**
 * Used both for missing records and for records the caller may not see, so
 * that the response never confirms another member's resource exists.
 */
export const notFound = (resource: string) =>
  new AppError(404, 'not_found', `We could not find that ${resource}.`);

export const conflict = (code: string, message: string) => new AppError(409, code, message);

export const unprocessable = (message: string, details?: FieldIssue[]) =>
  new AppError(422, 'validation_failed', message, details);
