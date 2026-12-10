import type { SalaryExtractInput, SalaryExtractor } from './extractor';
import type { ExtractedSalary } from './types';

/** Answers by file name. A name it does not know fails, as an unreadable file does. */
export class FakeSalaryExtractor implements SalaryExtractor {
  readonly calls: SalaryExtractInput[] = [];
  constructor(private readonly byFilename: Record<string, ExtractedSalary> = {}) {}

  async extract(input: SalaryExtractInput): Promise<ExtractedSalary> {
    this.calls.push(input);
    const found = this.byFilename[input.filename];
    if (!found) throw new Error(`FakeSalaryExtractor has no fixture for "${input.filename}"`);
    return found;
  }
}
