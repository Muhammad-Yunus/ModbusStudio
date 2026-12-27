/**
 * Safe JSON response helpers for Modbus Studio API requests.
 * Prevents cryptic "Unexpected token '<'" errors when a reverse proxy or
 * restarting backend temporarily returns an HTML error page (e.g. 502/503).
 */

const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);

function isHtmlLike(body: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html')) return true;
  const trimmed = body.trimStart().slice(0, 64).toLowerCase();
  return trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html');
}

export class NonJsonResponseError extends Error {
  status: number;
  isGatewayHtml: boolean;

  constructor(message: string, status: number, isGatewayHtml: boolean) {
    super(message);
    this.name = 'NonJsonResponseError';
    this.status = status;
    this.isGatewayHtml = isGatewayHtml;
  }
}

export async function parseJsonResponse<T>(res: Response, endpoint: string): Promise<T> {
  const contentType = res.headers.get('content-type') ?? '';
  const text = await res.text();

  if (!text.trim()) {
    throw new NonJsonResponseError(
      `Empty response (HTTP ${res.status}) from ${endpoint}. Check that the Modbus backend is running.`,
      res.status,
      TRANSIENT_GATEWAY_STATUSES.has(res.status)
    );
  }

  if (isHtmlLike(text, contentType)) {
    const gatewayHint = TRANSIENT_GATEWAY_STATUSES.has(res.status)
      ? 'The backend server is restarting or temporarily unreachable. Please try again in a moment.'
      : 'Expected JSON from the Modbus backend, but received an HTML page (check backend routing / deployment).';
    throw new NonJsonResponseError(
      `Backend returned HTML (HTTP ${res.status}) for ${endpoint}. ${gatewayHint}`,
      res.status,
      TRANSIENT_GATEWAY_STATUSES.has(res.status)
    );
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new NonJsonResponseError(
      `Invalid JSON response (HTTP ${res.status}) from ${endpoint}.`,
      res.status,
      false
    );
  }
}

export interface FetchJsonOptions {
  /**
   * Retry transient HTML 502/503/504 proxy responses once.
   * Enable ONLY for idempotent operations (connect/read/health/logs).
   * NEVER enable for Modbus write commands (FC05/06/15/16).
   */
  retryOnGatewayHtml?: boolean;
  retryDelayMs?: number;
}

export async function fetchJson<T>(
  url: string,
  init?: RequestInit,
  options?: FetchJsonOptions
): Promise<T> {
  const maxAttempts = options?.retryOnGatewayHtml ? 2 : 1;
  const delayMs = options?.retryDelayMs ?? 600;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, init);
      return await parseJsonResponse<T>(res, url);
    } catch (err) {
      lastError = err;
      const shouldRetry =
        attempt < maxAttempts &&
        err instanceof NonJsonResponseError &&
        err.isGatewayHtml;
      if (!shouldRetry) throw err;
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}
