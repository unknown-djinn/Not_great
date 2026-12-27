import "server-only";
/** An error whose message is safe to show to the person. Anything else becomes a generic 500. */
export class HttpError extends Error {
  constructor(public status: number, public code: string, public publicMessage: string, public extra?: Record<string, unknown>) {
    super(publicMessage);
  }
}
