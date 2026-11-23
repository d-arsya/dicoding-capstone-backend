import { z } from 'zod';

const dateRange = z
  .object({
    from: z.string().date().optional(),
    to: z.string().date().optional(),
  })
  .superRefine((value, context) => {
    if (Boolean(value.from) !== Boolean(value.to)) {
      context.addIssue({
        code: 'custom',
        message: 'Tanggal mulai dan selesai harus diisi bersamaan',
        path: [value.from ? 'to' : 'from'],
      });
      return;
    }
    if (!value.from || !value.to) return;
    if (value.from > value.to) {
      context.addIssue({
        code: 'custom',
        message: 'Tanggal mulai tidak boleh setelah tanggal selesai',
        path: ['from'],
      });
      return;
    }
    const days =
      (Date.parse(`${value.to}T00:00:00Z`) -
        Date.parse(`${value.from}T00:00:00Z`)) /
        86_400_000 +
      1;
    if (days > 366)
      context.addIssue({
        code: 'custom',
        message: 'Rentang tanggal maksimal 366 hari',
        path: ['to'],
      });
  });

export const reportingOverviewSchema = dateRange;

export const reportingShiftListSchema = dateRange.and(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
);

/** Percakapan disimpan 30 hari, jadi rentang dasbor Asisten AI dibatasi 30 hari. */
export const ASSISTANT_REPORT_MAX_DAYS = 30;

export const reportingAssistantSchema = dateRange.superRefine(
  (value, context) => {
    if (!value.from || !value.to) return;
    const days =
      (Date.parse(`${value.to}T00:00:00Z`) -
        Date.parse(`${value.from}T00:00:00Z`)) /
        86_400_000 +
      1;
    if (days > ASSISTANT_REPORT_MAX_DAYS)
      context.addIssue({
        code: 'custom',
        message: `Rentang data asisten maksimal ${ASSISTANT_REPORT_MAX_DAYS} hari`,
        path: ['to'],
      });
  },
);

export type ReportingAssistantInput = z.infer<typeof reportingAssistantSchema>;
export type ReportingOverviewInput = z.infer<typeof reportingOverviewSchema>;
export type ReportingShiftListInput = z.infer<typeof reportingShiftListSchema>;
