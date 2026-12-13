/** An error with the HTTP status the request handler should answer; anything else is a 500. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
