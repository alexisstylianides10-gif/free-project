export const EVENT_CATEGORIES = {
  family: 'Family',
  appointment: 'Appointment',
  school: 'School and university',
  work: 'Work',
  holiday: 'Holiday',
  celebration: 'Celebration',
  other: 'Other',
} as const
export const EXPENSE_CATEGORIES = {
  groceries: 'Groceries',
  home: 'Home and bills',
  education: 'Education',
  travel: 'Travel',
  health: 'Health',
  transport: 'Transport',
  leisure: 'Leisure',
  gifts: 'Gifts',
  other: 'Other',
} as const
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'AUD', 'CAD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'RON', 'BGN', 'TRY', 'AED', 'INR', 'ZAR', 'NZD', 'SGD', 'BRL'] as const
export const REACTIONS = ['❤️', '😂', '👍', '🎉', '😮', '😢'] as const

export const PASSWORD_MIN = 10
export const PASSWORD_MAX = 128
export const INVITE_DAYS = 7
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const IMAGE_MAX = 15 * 1024 * 1024
export const VIDEO_MAX = 90 * 1024 * 1024
export const DOCUMENT_MAX = 15 * 1024 * 1024
