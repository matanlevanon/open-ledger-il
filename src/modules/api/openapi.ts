import { z } from 'zod';
import { AMOUNT_KEYS, YTD_KEYS } from '../salary/types';
import { ApiClientInput, ApiDraftInput, DRAFT_TYPES } from './schemas';

/**
 * R41: OpenAPI 3.1 for /v1. The request bodies come from the zod schemas the router parses with.
 * The answers are written here by hand. A test checks every route of the router is listed.
 */

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const money = { type: 'integer', description: 'Minor units: agorot or cents. 11800 is 118.00.' };
const nullable = (type: string) => ({ type: [type, 'null'] });

const pageOf = (item: string) => ({
  type: 'object',
  required: ['data', 'nextCursor'],
  properties: { data: { type: 'array', items: ref(item) }, nextCursor: { ...nullable('string'), description: 'Pass as `cursor` for the next page. Null on the last page.' } },
});

const pagingParams = [
  { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
  { name: 'cursor', in: 'query', schema: { type: 'string' }, description: '`nextCursor` from the previous page.' },
  { name: 'updatedSince', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'Only rows changed after this time, to sync changes only.' },
];
const dateParam = (name: string, description: string) => ({ name, in: 'query', schema: { type: 'string', format: 'date' }, description });
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };

const errors = (...codes: number[]) =>
  Object.fromEntries(codes.map((code) => [String(code), { description: ERROR_TEXT[code], content: { 'application/json': { schema: ref('Error') } } }]));

const ERROR_TEXT: Record<number, string> = {
  400: 'Bad request.',
  401: 'Missing, unknown or revoked key.',
  403: 'The key belongs to another business, or a read key on a write call (scope_required).',
  404: 'No such record in this business.',
  409: 'Conflict, for example a PDF of a document that is not final, or an Idempotency-Key reused with another body.',
  422: 'A field is not valid.',
  429: 'More than 120 requests in a minute. Wait for Retry-After seconds.',
};

const read = (summary: string, schema: object, extra: { parameters?: object[]; description?: string } = {}) => ({
  get: {
    summary,
    ...(extra.description ? { description: extra.description } : {}),
    parameters: extra.parameters ?? [],
    responses: { '200': { description: 'OK', content: { 'application/json': { schema } } }, ...errors(401, 403, 404, 422, 429) },
  },
});

export function buildOpenApi(origin: string) {
  const clientBody = z.toJSONSchema(ApiClientInput, { io: 'input' });
  const draftBody = z.toJSONSchema(ApiDraftInput, { io: 'input' });
  return {
    openapi: '3.1.0',
    info: {
      title: 'Open Ledger IL API',
      version: '1.0.0',
      description:
        'Read the Ledger, and with a write key create clients and draft documents. No call finalizes, sends, credits or deletes a document: issuing a tax document stays a person\'s act in the Ledger. ' +
        'Money is in minor units with a currency. Dates are YYYY-MM-DD, times ISO UTC. Lists page with `limit` and `cursor`.',
    },
    servers: [{ url: `${origin}/v1` }],
    security: [{ apiKey: [], businessId: [] }],
    components: {
      securitySchemes: {
        apiKey: { type: 'http', scheme: 'bearer', description: 'Authorization: Bearer ol_live_... Made in Settings > MCP and API.' },
        businessId: { type: 'apiKey', in: 'header', name: 'X-Business-Id', description: 'The Business ID from Settings > MCP and API, or the business tax number.' },
      },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' } } } },
          example: { error: { code: 'unauthorized', message: 'A valid API key is required.' } },
        },
        Business: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            nameEn: nullable('string'),
            nameHe: nullable('string'),
            taxId: nullable('string'),
            entityType: { type: 'string', enum: ['osek_patur', 'osek_murshe', 'company'] },
            legalMode: { type: 'string', enum: ['patur', 'murshe'], description: 'patur: עוסק פטור. murshe: עוסק מורשה.' },
            currency: { type: 'string', example: 'ILS' },
            addressEn: nullable('string'),
            addressHe: nullable('string'),
            email: nullable('string'),
            phone: nullable('string'),
          },
        },
        Client: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            nameEn: nullable('string'),
            nameHe: nullable('string'),
            companyId: nullable('string'),
            email: nullable('string'),
            currency: { type: 'string' },
            active: { type: 'boolean' },
            brandId: { ...nullable('integer'), description: 'The home brand. Null: the default brand.' },
            openBalance: { type: 'object', additionalProperties: money, description: 'Open amount per currency.', example: { ILS: 11800 } },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Document: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            type: { type: 'string', description: 'Type code: QT quote, PR payment request, PF pro forma, 300 transaction invoice, 305 tax invoice, 320 tax invoice receipt, 330 credit, 400 receipt, 405 credit receipt.' },
            typeName: { type: 'string' },
            number: { ...nullable('string'), example: 'PR-0004' },
            status: { type: 'string', enum: ['draft', 'final', 'cancelled', 'awaiting_allocation', 'allocation_pending', 'allocation_refused'] },
            state: { type: 'string', description: 'open, partial, paid, converted, final, credited and so on.' },
            date: { type: 'string', format: 'date' },
            dueDate: { ...nullable('string'), format: 'date' },
            clientId: nullable('integer'),
            clientName: nullable('string'),
            currency: { type: 'string' },
            totals: {
              type: 'object',
              properties: { subtotal: money, vat: money, total: money, paid: { ...money, type: ['integer', 'null'] }, open: { ...money, type: ['integer', 'null'] } },
            },
            allocationNumber: nullable('string'),
            relatedDocumentIds: { type: 'array', items: { type: 'integer' } },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        DocumentDetail: {
          allOf: [
            ref('Document'),
            {
              type: 'object',
              properties: {
                exchangeRate: nullable('string'),
                vatRateBp: { ...nullable('integer'), description: 'VAT in basis points: 1800 is 18%.' },
                lines: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { description: { type: 'string' }, quantity: { type: 'number' }, quantityMilli: { type: 'integer' }, unitPrice: money, discount: money, vatRateBp: nullable('integer'), lineTotal: money },
                  },
                },
                payments: {
                  type: 'array',
                  items: { type: 'object', properties: { date: { type: 'string', format: 'date' }, method: { type: 'string' }, amount: money, currency: { type: 'string' }, reference: nullable('string') } },
                },
              },
            },
          ],
        },
        Draft: { allOf: [ref('DocumentDetail'), { type: 'object', properties: { editUrl: { type: 'string', description: 'The Ledger page where a person checks and issues the draft.' } } }] },
        Payment: {
          type: 'object',
          properties: { id: { type: 'integer' }, documentId: { type: 'integer' }, date: { type: 'string', format: 'date' }, method: { type: 'string' }, amount: money, currency: { type: 'string' }, reference: nullable('string'), createdAt: { type: 'string', format: 'date-time' } },
        },
        Expense: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            status: { type: 'string', enum: ['new', 'filed', 'not_expense', 'duplicate', 'returned'] },
            supplierName: nullable('string'),
            supplierTaxId: nullable('string'),
            documentType: nullable('string'),
            documentNumber: nullable('string'),
            date: { ...nullable('string'), format: 'date' },
            currency: { type: 'string' },
            total: money,
            vat: money,
            totalIls: { ...money, type: ['integer', 'null'] },
            category: nullable('string'),
            readStatus: { type: ['string', 'null'], enum: ['read', 'failed', 'manual', null] },
            ratesSource: { type: 'string', enum: ['legacy', 'category', 'manual'], description: 'legacy: added before rates and counted in full. category: by the category. manual: typed.' },
            incomeTaxBp: { ...nullable('integer'), description: 'Recognized for income tax, in basis points. 4500 is 45%.' },
            vatBp: { ...nullable('integer'), description: 'Recognized for VAT, in basis points.' },
            recognizedIls: { ...money, type: ['integer', 'null'], description: 'Recognized for income tax, in ILS minor units. 0 for a fixed asset, which counts through depreciation.' },
            vatDeductibleIls: { ...money, type: ['integer', 'null'] },
            vatNondeductibleIls: { ...money, type: ['integer', 'null'] },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Employer: {
          type: 'object',
          properties: { id: { type: 'integer' }, name: { type: 'string' }, taxFileNumber: nullable('string'), companyId: nullable('string'), active: { type: 'boolean' } },
        },
        SalarySlip: {
          type: 'object',
          description: "The owner's own payslip. Amounts are ILS minor units, null when unknown.",
          properties: {
            id: { type: 'integer' },
            status: { type: 'string', enum: ['new', 'filed', 'returned'] },
            month: { ...nullable('string'), description: 'YYYY-MM' },
            employerId: nullable('integer'),
            employerName: nullable('string'),
            currency: { type: 'string' },
            ...Object.fromEntries([...AMOUNT_KEYS, ...YTD_KEYS].map((k) => [k, { ...money, type: ['integer', 'null'] }])),
            creditPoints: nullable('string'),
            netWarning: { type: 'boolean', description: 'Gross minus the deductions misses net by more than 1 ILS.' },
            fileAttached: { type: 'boolean' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Supplier: {
          type: 'object',
          properties: { id: { type: 'integer' }, name: { type: 'string' }, taxId: nullable('string'), country: { type: 'string' }, currency: { type: 'string' }, updatedAt: { type: 'string', format: 'date-time' } },
        },
        VatFigures: {
          type: 'object',
          description: 'Whole shekels, as the Tax Authority form takes them.',
          properties: {
            incomeItems: {
              type: 'array',
              description: 'Taxable sales per VAT rate. Two only when the rate changed in the period.',
              items: { type: 'object', properties: { income: { type: 'integer' }, vatRate: { type: 'number', example: 18 }, incomeVat: { type: 'integer' } } },
            },
            exemptIncome: { type: 'integer', description: 'Exempt and zero-rated sales.' },
            assetVat: { type: 'integer', description: 'Input VAT on equipment.' },
            expenseVat: { type: 'integer', description: 'Other input VAT.' },
            totalVat: { type: 'integer', description: 'Never negative. reportType says which way it goes.' },
            reportType: { type: 'integer', enum: [1, 2, 3], description: '1 to pay, 2 refund, 3 zero.' },
            signedTotal: { type: 'integer', description: 'To pay when positive, to receive when negative.' },
          },
        },
        VatFiling: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            period: { type: 'string', example: '202610' },
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
            filedOn: { type: 'string', format: 'date' },
            reference: nullable('string'),
            paymentMinor: { ...money, type: ['integer', 'null'] },
            figures: { type: 'object', description: 'The figures as filed, in whole shekels.', additionalProperties: { type: 'integer' } },
          },
        },
        VatReport: {
          type: 'object',
          properties: {
            period: { type: 'string', description: 'YYYYMM. The even month of a two-month period.', example: '202610' },
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
            reporting: { type: 'string', enum: ['monthly', 'bimonthly'] },
            ended: { type: 'boolean' },
            corporateNumber: nullable('string'),
            figures: ref('VatFigures'),
            dueDate: { type: 'string', format: 'date' },
            dueDateEstimated: { type: 'boolean', description: 'True when the Tax Authority has not published the date.' },
            warnings: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } } },
            filed: { type: 'boolean' },
            filing: { oneOf: [ref('VatFiling'), { type: 'null' }] },
            changedSinceFiling: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, filed: { type: 'integer' }, now: { type: 'integer' } } } },
          },
        },
        Contract: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            kind: { type: 'string', enum: ['contract', 'work_order'] },
            title: { type: 'string' },
            status: { type: 'string', enum: ['draft', 'sent', 'viewed', 'signed', 'declined', 'expired', 'void'] },
            origin: { type: 'string', description: 'ledger, or external for a contract signed elsewhere and filed.' },
            source: { type: 'string', enum: ['template', 'upload'], description: 'template, or upload for a contract made from your own PDF.' },
            clientId: { type: 'integer' },
            signerName: nullable('string'),
            signerEmail: nullable('string'),
            brandId: nullable('integer'),
            createdAt: { type: 'string', format: 'date-time' },
            sentAt: nullable('string'),
            signedAt: nullable('string'),
            statusChangedAt: { type: 'string', format: 'date-time' },
            fees: { type: 'array', description: 'A work order: the fee total of the ticked services per currency.', items: { type: 'object', properties: { currency: { type: 'string' }, amountMinor: { type: 'integer' } } } },
            includedTemplateId: nullable('integer'),
            attachments: {
              type: 'array',
              description: 'The appendices in order, A first: title, upload or document, and the SHA-256 of the PDF. No files.',
              items: { type: 'object', properties: { title: { type: 'string' }, source: { type: 'string', enum: ['upload', 'document'] }, sha256: { type: 'string' } } },
            },
          },
        },
        ClientInput: clientBody,
        DraftInput: draftBody,
      },
    },
    paths: {
      '/openapi.json': { get: { summary: 'This document. No key needed.', security: [], responses: { '200': { description: 'OpenAPI 3.1' } } } },
      '/business': read('The business', ref('Business')),
      '/clients': {
        ...read('Clients', pageOf('Client'), {
          parameters: [...pagingParams, { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Name, company id or email contains.' },
            { name: 'active', in: 'query', schema: { type: 'boolean' } },
            { name: 'brands', in: 'query', schema: { type: 'string' }, description: 'Brand ids, comma separated. Empty: every brand. The default brand includes clients with no brand.' },
          ],
        }),
        post: {
          summary: 'Create a client (write key)',
          parameters: [{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: ref('ClientInput'), example: { nameEn: 'Acme Ltd', email: 'billing@acme.example', companyId: '515555555' } } } },
          responses: { '201': { description: 'Created', content: { 'application/json': { schema: ref('Client') } } }, ...errors(401, 403, 409, 422, 429) },
        },
      },
      '/clients/{id}': read('One client', ref('Client'), { parameters: [idParam] }),
      '/documents': {
        ...read('Documents', pageOf('Document'), {
          parameters: [
            ...pagingParams,
            { name: 'type', in: 'query', schema: { type: 'string' }, description: 'Type codes, comma separated: 305,320' },
            { name: 'status', in: 'query', schema: { type: 'string' } },
            dateParam('from', 'Document date from'),
            dateParam('to', 'Document date to'),
            { name: 'clientId', in: 'query', schema: { type: 'integer' } },
          ],
        }),
        post: {
          summary: 'Create a draft document (write key)',
          description: `Types: ${DRAFT_TYPES.join(', ')}. A draft has no number. A person issues it in the Ledger at editUrl.`,
          parameters: [{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string' }, description: 'The same key and body within 24 hours returns the first answer.' }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: ref('DraftInput'), example: { type: 'PR', clientId: 12, lines: [{ description: 'Consulting, October', unitPriceMinor: 500000 }] } } },
          },
          responses: { '201': { description: 'Created', content: { 'application/json': { schema: ref('Draft') } } }, ...errors(401, 403, 404, 409, 422, 429) },
        },
      },
      '/documents/{id}': read('One document with lines and payments', ref('DocumentDetail'), { parameters: [idParam] }),
      '/documents/{id}/pdf': {
        get: {
          summary: 'The client copy PDF of a final document',
          parameters: [idParam],
          responses: { '200': { description: 'PDF', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } }, ...errors(401, 403, 404, 409, 429) },
        },
      },
      '/payments': read('Payments recorded on final documents', pageOf('Payment'), { parameters: [...pagingParams, dateParam('from', 'Paid on from'), dateParam('to', 'Paid on to')] }),
      '/expenses': read('Expenses', pageOf('Expense'), {
        parameters: [...pagingParams, dateParam('from', 'Document date from'), dateParam('to', 'Document date to'), { name: 'status', in: 'query', schema: { type: 'string' } }],
      }),
      '/employers': read("The owner's own employers", { type: 'object', properties: { data: { type: 'array', items: ref('Employer') } } }),
      '/salary-slips': read("The owner's own payslips. Not business income.", pageOf('SalarySlip'), {
        parameters: [...pagingParams, { name: 'year', in: 'query', schema: { type: 'integer' } }, { name: 'status', in: 'query', schema: { type: 'string' } }],
      }),
      '/suppliers': read('Suppliers', pageOf('Supplier'), { parameters: pagingParams }),
      '/vat-report': read('The periodic VAT report. 409 for a business that charges no VAT.', ref('VatReport'), {
        parameters: [{ name: 'period', in: 'query', schema: { type: 'string', pattern: '^\\d{6}$' }, description: 'YYYYMM. Default: the last period that ended.' }],
      }),
      '/vat-report/filings': read('The VAT reports marked as filed, newest first', { type: 'object', properties: { data: { type: 'array', items: ref('VatFiling') } } }),
      '/contracts': read('Contracts and work orders. With updatedSince: those whose status changed after it, oldest change first. Read only.', { type: 'object', properties: { data: { type: 'array', items: ref('Contract') }, hasMore: { type: 'boolean' } } }, {
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
          { name: 'updatedSince', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'Only contracts whose status changed after this time. Poll with the last statusChangedAt.' },
        ],
      }),
      '/contracts/{id}': read('One contract or work order', ref('Contract'), { parameters: [idParam] }),
    },
  };
}
