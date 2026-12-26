import { z } from 'zod';
import { dateString } from '../documents/schemas';

const id = z.number().int().positive();
const note = z.string().trim().max(500, 'Keep the note under 500 characters.').nullish();
const minutes = z.number().int().min(1, 'Enter the time, for example 1:30 or 1.5.').max(1440, 'A day has 24 hours.');

export const timerInput = z.object({ clientId: id, itemId: id, note, billable: z.boolean().default(true) });
export const timerPatch = z.object({ note });

export const entryInput = z.object({ clientId: id, itemId: id, minutes, note, billable: z.boolean().default(true) });
/** One day at a time, the way the End of day page saves. */
export const dayInput = z.object({ date: dateString, entries: z.array(entryInput).min(1, 'Add at least one line.').max(50) });
export const entryPatch = z.object({
  clientId: id.optional(),
  itemId: id.optional(),
  date: dateString.optional(),
  minutes: minutes.optional(),
  note,
  billable: z.boolean().optional(),
});

export const billInput = z.object({ entryIds: z.array(id).min(1, 'Tick at least one entry.').max(2000), attachTimesheet: z.boolean().default(true) });

export const ROUNDING = ['none', '15', '30'] as const;
export type Rounding = (typeof ROUNDING)[number];
export const settingsInput = z.object({ rounding: z.enum(ROUNDING) });

/** `rateMinor` null removes the client's own rate, so the service's price counts again. */
export const rateInput = z.object({ clientId: id, itemId: id, rateMinor: z.number().int().min(0).refine(Number.isSafeInteger, 'Amount is too large.').nullable() });

export const reminderInput = z.object({
  enabled: z.boolean(),
  at: z.string().regex(/^([01]\d|2[0-3]):(00|15|30|45)$/, 'Pick a time on the quarter hour.'),
  days: z.array(z.number().int().min(0).max(6)).max(7),
});

export type TimerInput = z.infer<typeof timerInput>;
export type EntryInput = z.infer<typeof entryInput>;
export type EntryPatch = z.infer<typeof entryPatch>;
export type ReminderInput = z.infer<typeof reminderInput>;
