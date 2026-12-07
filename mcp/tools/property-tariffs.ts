import { z } from 'zod';
import type { ToolSink } from './sink.js';
import type { RentalApiClient } from '../client.js';

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const ListPropertyTariffsInput = z.object({
  propertyId: z.string().describe('Property ID'),
});

const AddPropertyTariffInput = z.object({
  propertyId: z.string().describe('Property ID'),
  validFrom: DateStr.describe('Date from which this SVJ tariff applies (YYYY-MM-DD)'),
  totalSvjAdvance: z.number().int().nonnegative().describe('Total SVJ monthly advance in haléře (CZK × 100)'),
  deductibleAmount: z.number().int().nonnegative().describe('Deductible portion (e.g. Fond oprav) not charged to tenant, in haléře'),
  deductibleNote: z.string().nullable().optional().describe('Description of what is deducted (e.g. "Fond oprav + správa")'),
  documentRef: z.string().nullable().optional().describe('Source evidence list document. Prefer a Google Drive link (https://drive.google.com/file/d/<id>/view) so the web UI can open it; use an absolute file path only when the file is not on Drive. The rocni-vyuctovani skill script drive_link.py produces this value.'),
  note: z.string().nullable().optional().describe('Internal note'),
});

const UpdatePropertyTariffInput = z.object({
  propertyId: z.string().describe('Property ID'),
  tariffId: z.string().describe('ID of the evidence list row to update (from property_tariffs_list)'),
  totalSvjAdvance: z.number().int().nonnegative().optional().describe('Total SVJ monthly advance in haléře (CZK × 100)'),
  deductibleAmount: z.number().int().nonnegative().optional().describe('Deductible portion not charged to tenant, in haléře'),
  deductibleNote: z.string().nullable().optional().describe('Description of what is deducted; null clears it'),
  documentRef: z.string().nullable().optional().describe('Source document link or path; null clears it. Prefer a Google Drive link over a local path.'),
  note: z.string().nullable().optional().describe('Internal note; null clears it'),
});

export async function listPropertyTariffs(client: RentalApiClient, args: z.infer<typeof ListPropertyTariffsInput>) {
  const data = await client.get<{ tariffs: unknown[] }>(`/api/properties/${args.propertyId}/tariffs`);
  return data.tariffs;
}

export async function addPropertyTariff(client: RentalApiClient, args: z.infer<typeof AddPropertyTariffInput>) {
  const { propertyId, ...body } = args;
  const data = await client.post<{ tariff: unknown }>(`/api/properties/${propertyId}/tariffs`, body);
  return data.tariff;
}

export async function updatePropertyTariff(client: RentalApiClient, args: z.infer<typeof UpdatePropertyTariffInput>) {
  const { propertyId, tariffId, ...body } = args;
  const data = await client.patch<{ tariff: unknown }>(`/api/properties/${propertyId}/tariffs/${tariffId}`, body);
  return data.tariff;
}

export function addPropertyTariffTools(server: ToolSink, client: RentalApiClient) {
  server.addTool({
    name: 'property_tariffs_list',
    description: 'List all SVJ tariff history for a property.',
    parameters: ListPropertyTariffsInput,
    execute: async (args) => JSON.stringify(await listPropertyTariffs(client, args), null, 2),
  });

  server.addTool({
    name: 'property_tariffs_add',
    description: 'Add an SVJ tariff entry to a property, specifying total advance and the deductible portion not charged to tenant.',
    parameters: AddPropertyTariffInput,
    execute: async (args) => JSON.stringify(await addPropertyTariff(client, args), null, 2),
  });

  server.addTool({
    name: 'property_tariffs_update',
    description: 'Fix an existing SVJ evidence list row in place: amounts, deductible note, documentRef or note. validFrom and validTo are immutable; a new SVJ předpis is a new row via property_tariffs_add.',
    parameters: UpdatePropertyTariffInput,
    execute: async (args) => JSON.stringify(await updatePropertyTariff(client, args), null, 2),
  });
}
