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

export type ReportingOverviewInput = z.infer<typeof reportingOverviewSchema>;
export type ReportingShiftListInput = z.infer<typeof reportingShiftListSchema>;
