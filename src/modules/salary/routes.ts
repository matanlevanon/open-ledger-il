import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { actorFrom } from '../../core/audit';
import { requireFeature, requireRole } from '../../core/auth';
import { businessIdOf } from '../../core/business';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { AppEnv } from '../../env';
import { readFile } from '../expenses/files';
import type { SalaryExtractor } from './extractor';
import * as service from './service';
import { AnnualUpdate, EmployerInput, EmployerUpdate, type SlipRow, SlipUpdate } from './types';

function idParam(c: Context<AppEnv>): number {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Expected a positive integer id.');
  return id;
}

const YearQuery = z.coerce.number().int().min(2000).max(2100).optional();

async function uploaded(c: Context<AppEnv>): Promise<service.UploadInput> {
  const file = (await c.req.formData()).get('file');
  if (!(file instanceof File)) throw new ValidationError('Attach a file under the "file" field.');
  return { bytes: await file.arrayBuffer(), filename: file.name, contentType: file.type || 'application/octet-stream' };
}

/** A slip as the screen reads it: the row, and whether gross minus deductions misses net. */
const view = (row: SlipRow) => ({ ...row, net_difference_minor: service.netDifference(row), net_warning: service.netWarning(row) });

/** R70 task 8b: /salary. The owner, and an accountant who reads income. An assistant reads no payslips. */
export function createSalaryRoutes(resolveExtractor: (env: AppEnv['Bindings']) => SalaryExtractor): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use('*', requireFeature('income_documents'));
  app.use('*', requireRole('owner', 'accountant'));
  const owner = requireRole('owner');

  app.get('/employers', async (c) => c.json({ employers: await service.listEmployers(c.env.DB, businessIdOf(c)) }));
  app.post('/employers', owner, async (c) => c.json({ employer: await service.createEmployer(c.env.DB, EmployerInput.parse(await c.req.json()), actorFrom(c)) }, 201));
  app.patch('/employers/:id', owner, async (c) => c.json({ employer: await service.updateEmployer(c.env.DB, idParam(c), EmployerUpdate.parse(await c.req.json()), actorFrom(c)) }));
  app.delete('/employers/:id', owner, async (c) => {
    await service.deleteEmployer(c.env.DB, idParam(c), actorFrom(c));
    return c.json({ deleted: true });
  });

  app.get('/slips', async (c) => c.json({ slips: (await service.listSlips(c.env.DB, businessIdOf(c), { year: YearQuery.parse(c.req.query('year')) })).map(view) }));
  app.post('/slips/upload', owner, async (c) => c.json({ slip: view(await service.uploadSlip(c.env, resolveExtractor(c.env), await uploaded(c), actorFrom(c))) }, 201));
  app.get('/slips/:id', async (c) => c.json({ slip: view(await service.getSlip(c.env.DB, idParam(c), businessIdOf(c))) }));
  app.patch('/slips/:id', owner, async (c) => c.json({ slip: view(await service.updateSlip(c.env.DB, idParam(c), SlipUpdate.parse(await c.req.json()), actorFrom(c))) }));
  app.delete('/slips/:id', owner, async (c) => {
    await service.deleteSlip(c.env.DB, idParam(c), actorFrom(c));
    return c.json({ deleted: true });
  });

  app.get('/annual', async (c) => c.json({ annual: await service.listAnnual(c.env.DB, businessIdOf(c), YearQuery.parse(c.req.query('year'))) }));
  app.post('/annual/upload', owner, async (c) => c.json(await service.uploadAnnual(c.env, resolveExtractor(c.env), await uploaded(c), actorFrom(c)), 201));
  app.get('/annual/:id', async (c) => c.json({ annual: await service.getAnnual(c.env.DB, idParam(c), businessIdOf(c)) }));
  app.patch('/annual/:id', owner, async (c) => c.json({ annual: await service.updateAnnual(c.env.DB, idParam(c), AnnualUpdate.parse(await c.req.json()), actorFrom(c)) }));
  app.delete('/annual/:id', owner, async (c) => {
    await service.deleteAnnual(c.env.DB, idParam(c), actorFrom(c));
    return c.json({ deleted: true });
  });

  app.get('/files/:id/download', async (c) => {
    const id = idParam(c);
    const file = await service.getSalaryFile(c.env.DB, id, businessIdOf(c));
    const object = await readFile(c.env, file.r2_key);
    if (!object) throw new NotFoundError('File', id);
    return new Response(object.body, {
      headers: {
        'Content-Type': file.content_type,
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
  return app;
}
