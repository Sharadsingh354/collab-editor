import { healthResponseSchema, type HealthResponse } from '@collab/shared';

/**
 * Reads /api/health. A 503 still carries a valid body (status "degraded"), so the status code is
 * not checked: a body that fails validation, or no JSON at all, means the API itself is down.
 */
export async function fetchHealth(fetchImpl: typeof fetch = fetch): Promise<HealthResponse> {
  const response = await fetchImpl('/api/health');
  const body: unknown = await response.json();
  return healthResponseSchema.parse(body);
}
