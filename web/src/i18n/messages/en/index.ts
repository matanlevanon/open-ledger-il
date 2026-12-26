import { access } from './access';
import { analytics } from './analytics';
import { contracts } from './contracts';
import { demo } from './demo';
import { design } from './design';
import { firm } from './firm';
import { common } from './common';
import { dashboard } from './dashboard';
import { documents } from './documents';
import { expenses } from './expenses';
import { importFeature } from './import';
import { ita } from './ita';
import { recognition } from './recognition';
import { salary } from './salary';
import { reports } from './reports';
import { settings } from './settings';
import { vatReport } from './vatReport';
import { onboarding } from './onboarding';
import { time } from './time';

/**
 * The English message catalog: one flat, dotted-key dictionary assembled from a file per
 * migrated area (R16 task 16). `he/index.ts` is typed against this object's keys, so a key
 * missing from the Hebrew catalog is a TypeScript error at build time.
 */
export const en = { ...common, ...dashboard, ...settings, ...documents, ...expenses, ...recognition, ...salary, ...vatReport, ...onboarding, ...reports, ...ita, ...access, ...importFeature, ...analytics, ...contracts, ...demo, ...design, ...firm, ...time };
