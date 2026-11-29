/** The refresh token was rejected or tokens are missing: the user must connect again. */
export class AuthError extends Error {}
/** fetch itself failed (offline, DNS, CORS): retry later. */
export class NetworkError extends Error {}
/** The worker/Strava answered with a non-success status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
