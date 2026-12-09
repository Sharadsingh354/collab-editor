export const ROLES = ['owner', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const CAPABILITIES = [
  'read',
  'edit',
  'share',
  'managePermissions',
  'delete',
  'viewVersions',
  'restoreVersion',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** The permission matrix from PRD section 5.6. Every authorization check goes through `can`. */
const ROLE_CAPABILITIES: Record<Role, ReadonlySet<Capability>> = {
  owner: new Set(CAPABILITIES),
  editor: new Set<Capability>(['read', 'edit', 'viewVersions', 'restoreVersion']),
  viewer: new Set<Capability>(['read', 'viewVersions']),
};

export function can(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role].has(capability);
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
