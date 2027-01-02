import { isRelativeDateOp, isTextField, TOP_RANGES } from './rules';
import type { Criteria, LimitUnit, Rule, RuleNode, SortKey } from './types';
import { t } from './i18n';

export const FIELD_LABELS: Record<Rule['field'], string> = t.fields;

export const TEXT_OPS = t.textOps;

export const NUMBER_OPS = t.numberOps;

const YEAR_OPS = { ...NUMBER_OPS, ...t.yearOps };

const DATE_OPS = { ...t.dateOps, ...YEAR_OPS };

export const TOP_OPS = t.topOps;

export const DATE_UNITS = t.dateUnits;

export const LIMIT_UNITS: Record<LimitUnit, string> = t.limitUnits;

export const opsFor = (field: Rule['field']): Record<string, string> =>
  isTextField(field) ? TEXT_OPS : field === 'topTracks' ? TOP_OPS : field === 'year' ? YEAR_OPS : field === 'added' ? DATE_OPS : NUMBER_OPS;

export const SORT_LABELS: Record<SortKey, string> = t.sorts;

function describeRule(r: RuleNode): string {
  if ('rules' in r) return `(${describeRules(r.match, r.rules)})`;
  const value = isRelativeDateOp(r.op)
    ? `${r.value} ${DATE_UNITS[(r.value2 || 'days') as keyof typeof DATE_UNITS]}`
    : r.op === 'between'
      ? t.describe.between(r.value, r.value2)
      : r.field === 'topTracks'
        ? TOP_RANGES[r.value as keyof typeof TOP_RANGES]
        : r.value;
  const field = r.field === 'artist' || r.field === 'year' ? t.shortFields[r.field] : FIELD_LABELS[r.field];
  return `${field} ${opsFor(r.field)[r.op]} ${value}`;
}

const describeRules = (match: Criteria['match'], rules: RuleNode[]) =>
  rules.map(describeRule).join(match === 'all' ? t.describe.and : t.describe.or);

export function describeCriteria({ match, rules, sort, limit, limitUnit = 'tracks' }: Criteria): string {
  const extras = [
    sort !== 'source' && t.describe.order(SORT_LABELS[sort]),
    limit && t.describe.max(limit, LIMIT_UNITS[limitUnit]),
  ].filter(Boolean);
  return [rules.length ? describeRules(match, rules) : t.describe.all, ...extras].join(' · ');
}
