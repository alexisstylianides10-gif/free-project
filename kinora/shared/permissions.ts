export const ROLES = ['admin', 'adult', 'member'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  adult: 'Adult member',
  member: 'Member',
}

export const PERMISSIONS = {
  'events.create': { group: 'Calendar', label: 'Create events' },
  'events.manage': { group: 'Calendar', label: "Edit other people's shared events" },
  'tasks.create': { group: 'Tasks and shopping', label: 'Create and assign tasks' },
  'tasks.manage': { group: 'Tasks and shopping', label: "Edit other people's tasks" },
  'shopping.edit': { group: 'Tasks and shopping', label: 'Edit shopping lists' },
  'posts.create': { group: 'Announcements', label: 'Publish announcements' },
  'posts.manage': { group: 'Announcements', label: 'Pin and remove announcements' },
  'trips.create': { group: 'Travel', label: 'Plan family trips' },
  'trips.manage': { group: 'Travel', label: "Edit other people's trips" },
  'finances.view': { group: 'Finances', label: 'See shared family expenses' },
  'finances.create': { group: 'Finances', label: 'Record expenses' },
  'finances.manage': { group: 'Finances', label: 'Set budgets and edit shared expenses' },
  'memories.upload': { group: 'Memories', label: 'Upload photos and videos' },
  'memories.manage': { group: 'Memories', label: "Remove other people's shared memories" },
  'family.admin': { group: 'Administration', label: 'Manage members, invitations and settings' },
} as const

export type Permission = keyof typeof PERMISSIONS
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[]

/** Permissions an administrator can switch on or off per person. Administration only follows the role. */
export const GRANTABLE = ALL_PERMISSIONS.filter((p) => p !== 'family.admin')

const ADULT: Permission[] = [
  'events.create', 'events.manage', 'tasks.create', 'tasks.manage', 'shopping.edit', 'posts.create',
  'trips.create', 'finances.view', 'finances.create', 'memories.upload',
]
const MEMBER: Permission[] = ['events.create', 'shopping.edit', 'memories.upload']

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: ALL_PERMISSIONS,
  adult: ADULT,
  member: MEMBER,
}

export type PermissionOverrides = Partial<Record<Permission, boolean>>

export function effectivePermissions(role: Role, overrides: PermissionOverrides): Permission[] {
  if (role === 'admin') return [...ALL_PERMISSIONS]
  return GRANTABLE.filter((p) => overrides[p] ?? ROLE_PERMISSIONS[role].includes(p))
}
