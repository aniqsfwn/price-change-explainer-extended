import { z } from 'zod'

// One schema per input, used by the page before sending and by the server on arrival.
export const ROLES = ['supplier', 'item_manager', 'procurement', 'admin'] as const
export const CURRENCIES = ['MYR', 'USD', 'EUR', 'CNY'] as const
export const PASSWORD_MIN = 12

const decimal = z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter a price such as 12.50. SAP keeps 2 decimals: for smaller prices choose price per 100 or 1000 units.')
  .refine(v => Number(v) > 0, 'The price must be more than zero.')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date as YYYY-MM-DD.')
  .refine(v => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, 'That date does not exist.')

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter your email address.').max(200),
  password: z.string().min(1, 'Enter your password.').max(200),
})

export const submissionSchema = z.object({
  material: z.string().regex(/^\d{1,18}$/, 'Choose an item.'),
  price: decimal,
  currency: z.enum(CURRENCIES, { message: 'Choose a currency.' }),
  per: z.enum(['1', '100', '1000'], { message: 'Choose price per 1, 100 or 1000 units.' }),
  effectiveDate: isoDate,
  reason: z.string().trim().min(10, 'Give the reason in at least 10 characters.').max(500, 'Keep the reason under 500 characters.'),
  idempotencyKey: z.string().uuid(),
})

export const decisionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
})
export const rejectSchema = z.object({
  reason: z.string().trim().min(5, 'Say why the submission is rejected (at least 5 characters).').max(500),
})

export const newUserSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter an email address.').max(200),
  name: z.string().trim().min(2, 'Enter a name.').max(120),
  role: z.enum(ROLES),
  supplierCode: z.string().regex(/^\d{1,10}$/).optional().nullable(),
  password: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(200),
}).refine(u => u.role !== 'supplier' || Boolean(u.supplierCode), { message: 'A supplier account needs a supplier.', path: ['supplierCode'] })

export const updateUserSchema = z.object({
  active: z.boolean().optional(),
  password: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(200).optional(),
})

export const compareQuerySchema = z.object({
  product: z.string().regex(/^\d{1,18}$/),
  at: isoDate.optional(),
  pending: z.enum(['0', '1']).optional(),
})

export type SubmissionInput = z.infer<typeof submissionSchema>
export type NewUser = z.infer<typeof newUserSchema>
