import type { en } from '../en';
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

/** Assembled the same way as `en/index.ts`. Typed against `en`'s keys for compile-time parity. */
export const he: Record<keyof typeof en, string> = {
  ...common,
  ...dashboard,
  ...settings,
  ...documents,
  ...expenses,
  ...recognition, ...salary, ...vatReport, ...onboarding, ...reports,
  ...ita,
  ...access,
  ...importFeature,
  ...analytics,
  ...contracts,
  ...demo,
  ...design,
  ...firm,
  ...time,
};
