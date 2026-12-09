import { z } from 'zod';

const serviceStateSchema = z.enum(['up', 'down']);
export type ServiceState = z.infer<typeof serviceStateSchema>;

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({
    postgres: serviceStateSchema,
    redis: serviceStateSchema,
  }),
  uptimeSeconds: z.number().nonnegative(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
