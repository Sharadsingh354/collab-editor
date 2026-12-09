import { z } from 'zod';
import { ROLES } from './roles';

/** Roles an owner can hand out. There is exactly one owner, and ownership is not transferable. */
export const SHAREABLE_ROLES = ['editor', 'viewer'] as const;
export type ShareableRole = (typeof SHAREABLE_ROLES)[number];

const shareableRoleSchema = z.enum(SHAREABLE_ROLES);

export const shareDocumentSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, 'Use 254 characters or fewer.')
    .pipe(z.email('Enter a valid email address.')),
  role: shareableRoleSchema,
});
export type ShareDocumentInput = z.infer<typeof shareDocumentSchema>;

export const changeRoleSchema = z.object({ role: shareableRoleSchema });
export type ChangeRoleInput = z.infer<typeof changeRoleSchema>;

export const setLinkSchema = z.object({ role: shareableRoleSchema });
export type SetLinkInput = z.infer<typeof setLinkSchema>;

export const collaboratorSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
});
export type Collaborator = z.infer<typeof collaboratorSchema>;

export const permissionEntrySchema = z.object({
  user: collaboratorSchema,
  role: z.enum(ROLES),
});
export type PermissionEntry = z.infer<typeof permissionEntrySchema>;

export const shareLinkSchema = z.object({
  url: z.url(),
  role: shareableRoleSchema,
});
export type ShareLink = z.infer<typeof shareLinkSchema>;

export const permissionsResponseSchema = z.object({
  permissions: z.array(permissionEntrySchema),
  link: shareLinkSchema.nullable(),
});
export type PermissionsResponse = z.infer<typeof permissionsResponseSchema>;

export const permissionResponseSchema = z.object({ permission: permissionEntrySchema });
export const shareLinkResponseSchema = z.object({ link: shareLinkSchema });
