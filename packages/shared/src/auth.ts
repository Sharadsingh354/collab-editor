import { z } from 'zod';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './constants';

// Emails are trimmed and lowercased before validation, so "Ada@Example.com " and
// "ada@example.com" are the same account everywhere (the database also enforces lowercase).
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Use 254 characters or fewer.')
  .pipe(z.email('Enter a valid email address.'));

const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name.')
  .max(80, 'Use 80 characters or fewer.');

export const registerSchema = z.object({
  email: emailSchema,
  displayName: displayNameSchema,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
    .max(PASSWORD_MAX_LENGTH, `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`),
});
export type RegisterInput = z.infer<typeof registerSchema>;

// Login does not enforce the length policy, so it never reveals what the policy is.
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(PASSWORD_MAX_LENGTH),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const updateProfileSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(2048, 'Use 2048 characters or fewer.')
      .refine((value) => /^https?:\/\//i.test(value), 'Use an http or https link.')
      .pipe(z.url('Enter a valid link.'))
      .nullable()
      .optional(),
  })
  .refine((value) => value.displayName !== undefined || value.avatarUrl !== undefined, {
    message: 'Provide at least one field to update.',
  });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const publicUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

export const authResponseSchema = z.object({ user: publicUserSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;
