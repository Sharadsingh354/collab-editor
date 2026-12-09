import {
  authResponseSchema,
  type LoginInput,
  type PublicUser,
  type RegisterInput,
  type UpdateProfileInput,
} from '@collab/shared';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

export const authApi = {
  async register(input: RegisterInput): Promise<PublicUser> {
    const { user } = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: input,
      parser: authResponseSchema,
    });
    return user;
  },

  async login(input: LoginInput): Promise<PublicUser> {
    const { user } = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: input,
      parser: authResponseSchema,
    });
    return user;
  },

  async logout(): Promise<void> {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  },

  /** The signed-in user, or null when there is no valid session (not an error for the UI). */
  async me(): Promise<PublicUser | null> {
    try {
      const { user } = await apiRequest('/api/auth/me', { parser: authResponseSchema });
      return user;
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return null;
      throw err;
    }
  },

  async updateProfile(input: UpdateProfileInput): Promise<PublicUser> {
    const { user } = await apiRequest('/api/auth/me', {
      method: 'PATCH',
      body: input,
      parser: authResponseSchema,
    });
    return user;
  },
};
