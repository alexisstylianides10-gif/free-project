import type { Repeat } from './dates'
import type { Permission, PermissionOverrides, Role } from './permissions'

export type { Repeat }
export type Reaction = { emoji: string; memberIds: string[] }

export interface Member {
  id: string
  name: string
  role: Role
  state: 'invited' | 'active' | 'removed'
  imageId: string | null
  birthday: string | null
  occupation: string | null
  location: string | null
  phone: string | null
  email: string | null
  about: string | null
  status: string | null
  livesAway: boolean
}
export type SharedField = 'birthday' | 'occupation' | 'location' | 'phone' | 'email' | 'status'
export interface Family {
  id: string
  name: string
  imageId: string | null
  timezone: string
  currency: string
  onboarded: boolean
}
export type NotificationType = 'message' | 'event' | 'task' | 'announcement' | 'birthday' | 'travel' | 'visit' | 'finance'
export type NotificationPrefs = Record<NotificationType, { app: boolean; push: boolean }>
export interface Me {
  user: { name: string; email: string; emailVerified: boolean }
  /** Null when the account does not belong to a family yet. */
  session: null | {
    member: Member
    hidden: SharedField[]
    family: Family
    permissions: Permission[]
    members: Member[]
    prefs: { notifications: NotificationPrefs; weekStart: number }
    unread: { messages: number; notifications: number }
    pushKey: string | null
    assistant: boolean
  }
}

export interface CalendarEvent {
  id: string
  /** Occurrence key within a series. */
  key: string
  title: string
  description: string | null
  location: string | null
  category: string
  visibility: 'family' | 'busy' | 'private'
  /** True when details are withheld from the viewer. */
  masked: boolean
  allDay: boolean
  startAt: number | null
  endAt: number | null
  startDate: string | null
  endDate: string | null
  timezone: string
  repeat: Repeat
  repeatInterval: number
  repeatUntil: string | null
  /** First occurrence, needed when editing a series. */
  series: { startAt: number | null; endAt: number | null; startDate: string | null; endDate: string | null }
  createdBy: string
  attendees: { memberId: string; response: 'pending' | 'yes' | 'maybe' | 'no' }[]
  reminders: number[]
  canEdit: boolean
  source: 'event' | 'birthday' | 'visit' | 'trip'
}

export interface Task {
  id: string
  title: string
  description: string | null
  priority: 'low' | 'normal' | 'high'
  dueDate: string | null
  repeat: Repeat
  assigneeId: string | null
  createdBy: string
  completedAt: number | null
  completedBy: string | null
  comments: number
  canEdit: boolean
  canComplete: boolean
}
export interface Comment { id: string; authorId: string; body: string; createdAt: number }
export interface ShoppingItem { id: string; name: string; quantity: string | null; addedBy: string; purchasedAt: number | null; purchasedBy: string | null }
export interface ShoppingList { id: string; name: string; assigneeId: string | null; createdBy: string; items: ShoppingItem[] }

export interface Conversation {
  id: string
  kind: 'family' | 'direct'
  /** The other person in a direct conversation. */
  withMemberId: string | null
  lastMessage: { body: string; senderId: string; createdAt: number; deleted: boolean } | null
  unread: number
}
export interface Message {
  id: string
  clientId: string
  senderId: string
  body: string
  createdAt: number
  deleted: boolean
  reactions: Reaction[]
}
export interface Thread { messages: Message[]; hasMore: boolean; readBy: { memberId: string; lastReadAt: number }[] }

export interface Post {
  id: string
  authorId: string
  title: string | null
  body: string
  pinned: boolean
  createdAt: number
  images: string[]
  reactions: Reaction[]
  comments: Comment[]
  canEdit: boolean
}

export interface Trip {
  id: string
  title: string
  destination: string
  startDate: string
  endDate: string
  participants: string[]
  createdBy: string
  canEdit: boolean
}
export interface TripDetail extends Trip {
  transport: string | null
  flight: string | null
  accommodation: string | null
  notes: string | null
  itinerary: { id: string; date: string; time: string | null; title: string; notes: string | null }[]
  /** Null when the viewer is not allowed to see the documents. */
  documents: { id: string; label: string; mediaId: string; name: string; size: number; uploadedBy: string }[] | null
}
export interface Visit {
  id: string
  memberId: string
  fromLocation: string | null
  arrivalDate: string
  returnDate: string | null
  travelInfo: string | null
  notes: string | null
}

export interface Expense {
  id: string
  title: string
  amount: number
  category: string
  date: string
  notes: string | null
  paidBy: string
  createdBy: string
  visibility: 'family' | 'restricted'
  shares: { memberId: string; amount: number; settledAt: number | null }[]
  canEdit: boolean
}
export interface FinanceMonth {
  month: string
  expenses: Expense[]
  total: number
  byCategory: { category: string; amount: number; budget: number | null }[]
  trend: { month: string; total: number }[]
  /** What each person still owes another, across all months the viewer may see. */
  owed: { from: string; to: string; amount: number }[]
}

export interface Album { id: string; title: string; description: string | null; date: string | null; createdBy: string; count: number; coverId: string | null; canEdit: boolean }
export interface Memory {
  id: string
  mediaId: string
  video: boolean
  hasThumb: boolean
  caption: string | null
  takenOn: string
  albumId: string | null
  visibility: 'family' | 'private'
  uploadedBy: string
  canEdit: boolean
}

export interface AppNotification { id: string; type: NotificationType; title: string; body: string | null; link: string; readAt: number | null; createdAt: number }

export interface Dashboard {
  events: CalendarEvent[]
  visits: Visit[]
  tasks: Task[]
  activity: { id: string; kind: 'post' | 'task' | 'memory' | 'message' | 'visit'; memberId: string; text: string; at: number; link: string }[]
  pinned: Post | null
}

export interface AdminOverview {
  members: (Member & { overrides: PermissionOverrides; permissions: Permission[]; joinedAt: number | null; lastSeenAt: number | null; invitation: Invitation | null })[]
  audit: { id: string; actorId: string | null; action: string; detail: string | null; createdAt: number }[]
}
export interface Invitation { id: string; status: 'pending' | 'registered' | 'expired' | 'revoked'; createdAt: number; expiresAt: number }
export interface NewInvitation { memberId: string; code: string; link: string; expiresAt: number; emailed: boolean }

/** Sent over the live connection. It only says what changed, never the content. */
export type Topic = 'me' | 'events' | 'tasks' | 'shopping' | 'messages' | 'posts' | 'travel' | 'finances' | 'memories' | 'notifications' | 'admin'
