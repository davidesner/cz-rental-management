import { createId } from '@paralleldrive/cuid2';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { propertyServiceTariff, property } from '../db/schema.js';
import { AppError } from '../errors.js';

export interface CreateTariffInput {
  validFrom: string;
  totalSvjAdvance: number;
  deductibleAmount: number;
  deductibleNote?: string | null;
  documentRef?: string | null;
  note?: string | null;
}

export interface UpdateTariffInput {
  totalSvjAdvance?: number;
  deductibleAmount?: number;
  deductibleNote?: string | null;
  documentRef?: string | null;
  note?: string | null;
}

export interface TariffRow {
  id: string;
  propertyId: string;
  validFrom: string;
  validTo: string | null;
  totalSvjAdvance: number;
  deductibleAmount: number;
  deductibleNote: string | null;
  documentRef: string | null;
  note: string | null;
  createdAt: Date;
}

async function assertPropertyInOrg(db: DB, orgId: string, propertyId: string, allowedPropertyIds: string[] | null) {
  if (allowedPropertyIds !== null && !allowedPropertyIds.includes(propertyId)) {
    throw new AppError('forbidden', 'no access');
  }
  const [p] = await db.select().from(property).where(and(eq(property.id, propertyId), eq(property.orgId, orgId)));
  if (!p) throw new AppError('not_found', 'property not in org');
}

export async function addPropertyTariff(db: DB, orgId: string, propertyId: string, allowedPropertyIds: string[] | null, input: CreateTariffInput): Promise<TariffRow> {
  await assertPropertyInOrg(db, orgId, propertyId, allowedPropertyIds);
  return db.transaction(async (tx) => {
    await tx.update(propertyServiceTariff)
      .set({ validTo: input.validFrom })
      .where(and(eq(propertyServiceTariff.propertyId, propertyId), isNull(propertyServiceTariff.validTo)));
    const id = createId();
    const [row] = await tx.insert(propertyServiceTariff).values({
      id, propertyId,
      validFrom: input.validFrom, validTo: null,
      totalSvjAdvance: input.totalSvjAdvance,
      deductibleAmount: input.deductibleAmount,
      deductibleNote: input.deductibleNote ?? null,
      documentRef: input.documentRef ?? null,
      note: input.note ?? null,
    }).returning();
    return row!;
  });
}

export async function listPropertyTariffs(db: DB, orgId: string, propertyId: string, allowedPropertyIds: string[] | null): Promise<TariffRow[]> {
  await assertPropertyInOrg(db, orgId, propertyId, allowedPropertyIds);
  return db.select().from(propertyServiceTariff).where(eq(propertyServiceTariff.propertyId, propertyId)).orderBy(asc(propertyServiceTariff.validFrom));
}

/**
 * Fix an evidenční list row in place (amounts, note, doklad). validFrom / validTo /
 * propertyId are immutable: they define the SCD2 timeline. A new předpis is a new row
 * via `addPropertyTariff`.
 */
export async function updatePropertyTariff(
  db: DB, orgId: string, propertyId: string, tariffId: string,
  allowedPropertyIds: string[] | null, input: UpdateTariffInput,
): Promise<TariffRow> {
  await assertPropertyInOrg(db, orgId, propertyId, allowedPropertyIds);
  const where = and(eq(propertyServiceTariff.id, tariffId), eq(propertyServiceTariff.propertyId, propertyId));
  const [existing] = await db.select().from(propertyServiceTariff).where(where);
  if (!existing) throw new AppError('not_found', 'tariff not in property');

  const patch: Record<string, unknown> = {};
  for (const key of ['totalSvjAdvance', 'deductibleAmount', 'deductibleNote', 'documentRef', 'note'] as const) {
    if (input[key] !== undefined) patch[key] = input[key];
  }
  if (Object.keys(patch).length === 0) return existing;

  const [row] = await db.update(propertyServiceTariff).set(patch).where(where).returning();
  return row!;
}
