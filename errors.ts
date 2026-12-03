export type GenerateErrorCode = "invalid_output" | "provider_quota" | "provider_auth" | "provider_model" | "provider_blocked" | "provider_error" | "timeout";

export class GenerateError extends Error {
  constructor(public code: GenerateErrorCode, public details: string[] = []) {
    super(code);
  }
}
export const HTTP_STATUS: Record<GenerateErrorCode, number> = {
  invalid_output: 502, provider_quota: 429, provider_auth: 503, provider_model: 503, provider_blocked: 422, provider_error: 502, timeout: 504,
};
