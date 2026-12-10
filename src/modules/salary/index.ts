import type { ModuleDef } from '../../core/module';
import type { Env } from '../../env';
import { AiSalaryExtractor, type SalaryExtractor } from './extractor';
import { createSalaryRoutes } from './routes';

/** R70 task 8b. Tests pass a fake extractor. */
export function createSalaryModule(resolveExtractor: (env: Env) => SalaryExtractor = (env) => new AiSalaryExtractor(env)): ModuleDef {
  return { name: 'salary', basePath: '/salary', routes: createSalaryRoutes(resolveExtractor) };
}

export const salaryModule = createSalaryModule();
