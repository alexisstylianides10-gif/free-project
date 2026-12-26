import { sql } from 'drizzle-orm'
import { type AnySQLiteColumn, check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { PermissionOverrides, Role } from '../../shared/permissions'

/*
 * Conventions
 * - Instants are UTC epoch milliseconds. Calendar dates with no time are 'YYYY-MM-DD' text.
 * - Money is stored in minor units (cents).
 * - Every family resource carries family_id, and every query filters on it.
 * - Content points at family_members, not users, so people can be included before they register.
 */
const id = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID())
const now = () => Date.now()
const created = () => integer('created_at').notNull().$defaultFn(now)
const updated = () => integer('updated_at').notNull().$defaultFn(now).$onUpdateFn(now)
const familyId = () => text('family_id').notNull().references(() => families.id, { onDelete: 'cascade' })
const member = (name: string) => text(name).notNull().references((): AnySQLiteColumn => familyMembers.id, { onDelete: 'cascade' })
const memberOrNull = (name: string) => text(name).references((): AnySQLiteColumn => familyMembers.id, { onDelete: 'set null' })
const deleted = () => integer('deleted_at')

/* ---------- Authentication (shape owned by Better Auth) ---------- */
const date = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
})
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: date('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
}, (t) => [index('sessions_user').on(t.userId)])
export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: date('access_token_expires_at'),
  refreshTokenExpiresAt: date('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
}, (t) => [index('accounts_user').on(t.userId)])
export const verifications = sqliteTable('verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: date('expires_at').notNull(),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
}, (t) => [index('verifications_identifier').on(t.identifier)])

/* ---------- Family ---------- */
export const families = sqliteTable('families', {
  id: id(),
  name: text('name').notNull(),
  imageId: text('image_id'),
  timezone: text('timezone').notNull().default('UTC'),
  currency: text('currency').notNull().default('EUR'),
  onboardedAt: integer('onboarded_at'),
  createdAt: created(),
  updatedAt: updated(),
})

export type SharedField = 'birthday' | 'occupation' | 'location' | 'phone' | 'email' | 'status'
export const familyMembers = sqliteTable('family_members', {
  id: id(),
  familyId: familyId(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  role: text('role').$type<Role>().notNull(),
  state: text('state').$type<'invited' | 'active' | 'removed'>().notNull().default('invited'),
  email: text('email'),
  imageId: text('image_id'),
  birthday: text('birthday'),
  occupation: text('occupation'),
  location: text('location'),
  phone: text('phone'),
  about: text('about'),
  status: text('status'),
  livesAway: integer('lives_away', { mode: 'boolean' }).notNull().default(false),
  /** Profile fields this person keeps to themselves. */
  hidden: text('hidden', { mode: 'json' }).$type<SharedField[]>().notNull().default(sql`'[]'`),
  permissions: text('permissions', { mode: 'json' }).$type<PermissionOverrides>().notNull().default(sql`'{}'`),
  joinedAt: integer('joined_at'),
  lastSeenAt: integer('last_seen_at'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  index('members_family').on(t.familyId),
  // One active family per account. This is also what stops two families claiming one account at once.
  uniqueIndex('members_active_user').on(t.userId).where(sql`${t.userId} is not null and ${t.state} = 'active'`),
  check('members_role', sql`${t.role} in ('admin','adult','member')`),
  check('members_state', sql`${t.state} in ('invited','active','removed')`),
])

export const familyInvitations = sqliteTable('family_invitations', {
  id: id(),
  familyId: familyId(),
  memberId: member('member_id'),
  role: text('role').$type<Role>().notNull(),
  /** HMAC of the code. The code itself is shown once and never stored. */
  codeHash: text('code_hash').notNull().unique(),
  createdBy: memberOrNull('created_by'),
  /** Account that registered with this code and still has to verify its email. */
  pendingUserId: text('pending_user_id').references(() => users.id, { onDelete: 'set null' }),
  expiresAt: integer('expires_at').notNull(),
  usedAt: integer('used_at'),
  usedBy: text('used_by').references(() => users.id, { onDelete: 'set null' }),
  revokedAt: integer('revoked_at'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('invitations_family').on(t.familyId), index('invitations_member').on(t.memberId), index('invitations_pending').on(t.pendingUserId)])

export const invitationAuditLogs = sqliteTable('invitation_audit_logs', {
  id: id(),
  familyId: familyId(),
  invitationId: text('invitation_id').notNull().references(() => familyInvitations.id, { onDelete: 'cascade' }),
  action: text('action').$type<'created' | 'emailed' | 'revoked' | 'registered' | 'accepted'>().notNull(),
  actorMemberId: memberOrNull('actor_member_id'),
  createdAt: created(),
}, (t) => [index('invitation_audit_family').on(t.familyId, t.createdAt)])

/* ---------- Files ---------- */
export type MediaKind = 'avatar' | 'family' | 'post' | 'memory' | 'document'
export const media = sqliteTable('media', {
  id: id(),
  familyId: familyId(),
  ownerId: member('owner_id'),
  kind: text('kind').$type<MediaKind>().notNull(),
  key: text('key').notNull().unique(),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
  name: text('name').notNull(),
  hasThumb: integer('has_thumb', { mode: 'boolean' }).notNull().default(false),
  /** Post, memory, trip document, member or family this file belongs to. Null until attached. */
  parentId: text('parent_id'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('media_family').on(t.familyId), index('media_parent').on(t.parentId)])

/* ---------- Calendar ---------- */
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'
export const events = sqliteTable('events', {
  id: id(),
  familyId: familyId(),
  createdBy: member('created_by'),
  title: text('title').notNull(),
  description: text('description'),
  location: text('location'),
  category: text('category').notNull().default('family'),
  /** family: everyone. busy: others only see a busy block. private: only the owner and invitees. */
  visibility: text('visibility').$type<'family' | 'busy' | 'private'>().notNull().default('family'),
  allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
  /** Timed events use start_at/end_at. All-day events use start_date/end_date (inclusive). */
  startAt: integer('start_at'),
  endAt: integer('end_at'),
  startDate: text('start_date'),
  endDate: text('end_date'),
  /** Repeats keep the wall-clock time of this zone across daylight-saving changes. */
  timezone: text('timezone').notNull(),
  repeat: text('repeat').$type<Repeat>().notNull().default('none'),
  repeatInterval: integer('repeat_interval').notNull().default(1),
  repeatUntil: text('repeat_until'),
  /** Local start dates of occurrences that were removed from the series. */
  skipped: text('skipped', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [
  index('events_family_start').on(t.familyId, t.startAt),
  check('events_times', sql`(${t.allDay} = 1 and ${t.startDate} is not null and ${t.endDate} >= ${t.startDate}) or (${t.allDay} = 0 and ${t.startAt} is not null and ${t.endAt} >= ${t.startAt})`),
])
export const eventAttendees = sqliteTable('event_attendees', {
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  memberId: member('member_id'),
  response: text('response').$type<'pending' | 'yes' | 'maybe' | 'no'>().notNull().default('pending'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [primaryKey({ columns: [t.eventId, t.memberId] }), index('attendees_member').on(t.memberId)])
export const eventReminders = sqliteTable('event_reminders', {
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  memberId: member('member_id'),
  minutesBefore: integer('minutes_before').notNull(),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.eventId, t.memberId, t.minutesBefore] })])

/* ---------- Tasks and shopping ---------- */
export const tasks = sqliteTable('tasks', {
  id: id(),
  familyId: familyId(),
  createdBy: member('created_by'),
  assigneeId: memberOrNull('assignee_id'),
  title: text('title').notNull(),
  description: text('description'),
  priority: text('priority').$type<'low' | 'normal' | 'high'>().notNull().default('normal'),
  dueDate: text('due_date'),
  repeat: text('repeat').$type<Repeat>().notNull().default('none'),
  completedAt: integer('completed_at'),
  completedBy: memberOrNull('completed_by'),
  /** For repeating tasks: the finished task this one follows. Unique, so a double tap cannot create two. */
  previousId: text('previous_id').references((): AnySQLiteColumn => tasks.id, { onDelete: 'set null' }),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('tasks_family').on(t.familyId, t.completedAt), index('tasks_assignee').on(t.assigneeId), uniqueIndex('tasks_previous').on(t.previousId)])
export const taskComments = sqliteTable('task_comments', {
  id: id(),
  taskId: text('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  authorId: member('author_id'),
  body: text('body').notNull(),
  createdAt: created(),
}, (t) => [index('task_comments_task').on(t.taskId)])
export const shoppingLists = sqliteTable('shopping_lists', {
  id: id(),
  familyId: familyId(),
  createdBy: member('created_by'),
  assigneeId: memberOrNull('assignee_id'),
  name: text('name').notNull(),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('shopping_lists_family').on(t.familyId)])
export const shoppingItems = sqliteTable('shopping_items', {
  id: id(),
  listId: text('list_id').notNull().references(() => shoppingLists.id, { onDelete: 'cascade' }),
  addedBy: member('added_by'),
  name: text('name').notNull(),
  quantity: text('quantity'),
  purchasedAt: integer('purchased_at'),
  purchasedBy: memberOrNull('purchased_by'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('shopping_items_list').on(t.listId)])

/* ---------- Communication ---------- */
export const conversations = sqliteTable('conversations', {
  id: id(),
  familyId: familyId(),
  kind: text('kind').$type<'family' | 'direct'>().notNull(),
  /** 'family', or both member ids sorted. Stops duplicate threads. */
  pairKey: text('pair_key').notNull(),
  lastMessageAt: integer('last_message_at'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [uniqueIndex('conversations_pair').on(t.familyId, t.pairKey)])
export const conversationMembers = sqliteTable('conversation_members', {
  conversationId: text('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  memberId: member('member_id'),
  lastReadAt: integer('last_read_at').notNull().default(0),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.conversationId, t.memberId] }), index('conversation_members_member').on(t.memberId)])
export const messages = sqliteTable('messages', {
  id: id(),
  conversationId: text('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  senderId: member('sender_id'),
  body: text('body').notNull(),
  /** Set by the sending device so a retry never posts twice. */
  clientId: text('client_id').notNull(),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('messages_conversation').on(t.conversationId, t.createdAt), uniqueIndex('messages_client').on(t.senderId, t.clientId)])
export const messageReactions = sqliteTable('message_reactions', {
  messageId: text('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
  memberId: member('member_id'),
  emoji: text('emoji').notNull(),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.messageId, t.memberId, t.emoji] })])

export const posts = sqliteTable('posts', {
  id: id(),
  familyId: familyId(),
  authorId: member('author_id'),
  title: text('title'),
  body: text('body').notNull(),
  pinnedAt: integer('pinned_at'),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('posts_family').on(t.familyId, t.createdAt)])
export const postComments = sqliteTable('post_comments', {
  id: id(),
  postId: text('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
  authorId: member('author_id'),
  body: text('body').notNull(),
  createdAt: created(),
}, (t) => [index('post_comments_post').on(t.postId)])
export const postReactions = sqliteTable('post_reactions', {
  postId: text('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
  memberId: member('member_id'),
  emoji: text('emoji').notNull(),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.postId, t.memberId, t.emoji] })])

/* ---------- Travel ---------- */
export const trips = sqliteTable('trips', {
  id: id(),
  familyId: familyId(),
  createdBy: member('created_by'),
  title: text('title').notNull(),
  destination: text('destination').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  transport: text('transport'),
  flight: text('flight'),
  accommodation: text('accommodation'),
  notes: text('notes'),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('trips_family').on(t.familyId, t.startDate), check('trips_dates', sql`${t.endDate} >= ${t.startDate}`)])
export const tripParticipants = sqliteTable('trip_participants', {
  tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
  memberId: member('member_id'),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.tripId, t.memberId] }), index('trip_participants_member').on(t.memberId)])
export const tripItineraries = sqliteTable('trip_itineraries', {
  id: id(),
  tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  time: text('time'),
  title: text('title').notNull(),
  notes: text('notes'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('itineraries_trip').on(t.tripId, t.date)])
/** Only visible to the people on the trip and whoever uploaded them. */
export const tripDocuments = sqliteTable('trip_documents', {
  id: id(),
  tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }),
  uploadedBy: member('uploaded_by'),
  mediaId: text('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  createdAt: created(),
}, (t) => [index('trip_documents_trip').on(t.tripId)])
/** Coming Home. */
export const visits = sqliteTable('visits', {
  id: id(),
  familyId: familyId(),
  memberId: member('member_id'),
  fromLocation: text('from_location'),
  arrivalDate: text('arrival_date').notNull(),
  returnDate: text('return_date'),
  travelInfo: text('travel_info'),
  notes: text('notes'),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('visits_family').on(t.familyId, t.arrivalDate), check('visits_dates', sql`${t.returnDate} is null or ${t.returnDate} >= ${t.arrivalDate}`)])

/* ---------- Finances ---------- */
export const expenses = sqliteTable('expenses', {
  id: id(),
  familyId: familyId(),
  createdBy: member('created_by'),
  paidBy: member('paid_by'),
  title: text('title').notNull(),
  amount: integer('amount').notNull(),
  category: text('category').notNull(),
  date: text('date').notNull(),
  notes: text('notes'),
  /** restricted: only the payer, the author and the people sharing it. Administrators get no exception. */
  visibility: text('visibility').$type<'family' | 'restricted'>().notNull().default('family'),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('expenses_family').on(t.familyId, t.date), check('expenses_amount', sql`${t.amount} > 0`)])
export const expenseShares = sqliteTable('expense_shares', {
  expenseId: text('expense_id').notNull().references(() => expenses.id, { onDelete: 'cascade' }),
  memberId: member('member_id'),
  amount: integer('amount').notNull(),
  settledAt: integer('settled_at'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [primaryKey({ columns: [t.expenseId, t.memberId] }), index('expense_shares_member').on(t.memberId), check('expense_shares_amount', sql`${t.amount} >= 0`)])
export const budgets = sqliteTable('budgets', {
  id: id(),
  familyId: familyId(),
  category: text('category').notNull(),
  monthlyLimit: integer('monthly_limit').notNull(),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [uniqueIndex('budgets_category').on(t.familyId, t.category), check('budgets_limit', sql`${t.monthlyLimit} > 0`)])

/* ---------- Memories ---------- */
export const albums = sqliteTable('albums', {
  id: id(),
  familyId: familyId(),
  createdBy: member('created_by'),
  title: text('title').notNull(),
  description: text('description'),
  date: text('date'),
  createdAt: created(),
  updatedAt: updated(),
  deletedAt: deleted(),
}, (t) => [index('albums_family').on(t.familyId)])
export const memories = sqliteTable('memories', {
  id: id(),
  familyId: familyId(),
  uploadedBy: member('uploaded_by'),
  albumId: text('album_id').references(() => albums.id, { onDelete: 'set null' }),
  mediaId: text('media_id').notNull().unique().references(() => media.id, { onDelete: 'cascade' }),
  caption: text('caption'),
  takenOn: text('taken_on').notNull(),
  visibility: text('visibility').$type<'family' | 'private'>().notNull().default('family'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('memories_family').on(t.familyId, t.takenOn), index('memories_album').on(t.albumId)])

/* ---------- System ---------- */
export type NotificationType = 'message' | 'event' | 'task' | 'announcement' | 'birthday' | 'travel' | 'visit' | 'finance'
export const notifications = sqliteTable('notifications', {
  id: id(),
  memberId: member('member_id'),
  type: text('type').$type<NotificationType>().notNull(),
  title: text('title').notNull(),
  body: text('body'),
  link: text('link').notNull(),
  /** Same key for one person means same notification: it is refreshed, or ignored, never doubled. */
  dedupeKey: text('dedupe_key').notNull(),
  readAt: integer('read_at'),
  createdAt: created(),
}, (t) => [index('notifications_member').on(t.memberId, t.createdAt), uniqueIndex('notifications_dedupe').on(t.memberId, t.dedupeKey)])
export type NotificationPrefs = Partial<Record<NotificationType, { app: boolean; push: boolean }>>
export const userPreferences = sqliteTable('user_preferences', {
  memberId: text('member_id').primaryKey().references(() => familyMembers.id, { onDelete: 'cascade' }),
  notifications: text('notifications', { mode: 'json' }).$type<NotificationPrefs>().notNull().default(sql`'{}'`),
  weekStart: integer('week_start').notNull().default(1),
  createdAt: created(),
  updatedAt: updated(),
})
export const pushSubscriptions = sqliteTable('push_subscriptions', {
  endpoint: text('endpoint').primaryKey(),
  memberId: member('member_id'),
  createdAt: created(),
}, (t) => [index('push_member').on(t.memberId)])
export const auditLogs = sqliteTable('audit_logs', {
  id: id(),
  familyId: familyId(),
  actorId: memberOrNull('actor_id'),
  action: text('action').notNull(),
  detail: text('detail'),
  createdAt: created(),
}, (t) => [index('audit_family').on(t.familyId, t.createdAt)])
export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: integer('reset_at').notNull(),
}, (t) => [index('rate_limits_reset').on(t.resetAt)])
