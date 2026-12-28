/** A refusal in the words of the protocol: RFC 6749 sections 4.1.2.1 and 5.2, RFC 7591, RFC 8707. */
export type OauthErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'invalid_scope'
  | 'invalid_target'
  | 'invalid_redirect_uri'
  | 'invalid_client_metadata'
  | 'unsupported_grant_type'
  | 'unsupported_response_type'
  | 'access_denied'
  | 'temporarily_unavailable';

export class OauthError extends Error {
  readonly code: OauthErrorCode;

  constructor(code: OauthErrorCode, text: string) {
    super(text);
    this.name = 'OauthError';
    this.code = code;
  }
}
