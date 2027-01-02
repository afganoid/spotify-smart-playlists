import { DATE_UNITS, FIELD_LABELS, opsFor } from '../lib/labels';
import { isRelativeDateOp, isRuleComplete, isTextField, TOP_RANGES } from '../lib/rules';
import type { Rule, RuleGroup, RuleNode } from '../lib/types';
import { t } from '../lib/i18n';

export const newRule = (): Rule => ({ id: crypto.randomUUID(), field: 'artist', op: 'contains', value: '' });

const newGroup = (match: RuleGroup['match']): RuleGroup => ({ id: crypto.randomUUID(), match, rules: [newRule()] });

const placeholder = (field: Rule['field']) =>
  field === 'genre' ? 'rock' : field === 'country' ? t.rules.countryPlaceholder : field === 'year' ? '1985' : field === 'duration' ? '3:30' : field === 'popularity' ? '0-100' : field === 'playCount' ? '5' : 'Soda Stereo';

const FORMAT_HINTS: Partial<Record<Rule['field'], string>> = t.rules.hints;

function fieldDefaults(field: Rule['field']): Partial<Rule> {
  if (field === 'topTracks') return { field, op: 'is', value: 'short_term', value2: '' };
  const op = isTextField(field) ? 'contains' : field === 'year' ? 'between' : field === 'added' ? 'inLast' : 'after';
  return { field, op, value: '', value2: field === 'added' ? 'days' : '' };
}

function RuleRow({ rule, withPopularity, removable, onChange, onRemove }: {
  rule: Rule;
  withPopularity: boolean;
  removable: boolean;
  onChange(rule: Rule): void;
  onRemove(): void;
}) {
  const change = (patch: Partial<Rule>) => onChange({ ...rule, ...patch });
  const relative = rule.field === 'added' && isRelativeDateOp(rule.op);
  const type = rule.field === 'added' && !relative ? 'date' : 'text';
  const invalid = rule.value.trim() !== '' && (rule.op !== 'between' || rule.value2) && !isRuleComplete(rule);

  return (
    <div className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:grid-cols-2 max-sm:rounded-lg max-sm:border max-sm:border-line max-sm:p-2">
      <select className="field" aria-label={t.rules.field} value={rule.field} onChange={(e) => change(fieldDefaults(e.target.value as Rule['field']))}>
        {Object.entries(FIELD_LABELS)
          .filter(([field]) => withPopularity || field !== 'popularity')
          .map(([field, label]) => (
            <option key={field} value={field}>
              {label}
            </option>
          ))}
      </select>
      <select
        className="field"
        aria-label={t.rules.condition}
        value={rule.op}
        onChange={(e) => {
          const op = e.target.value as Rule['op'];
          // A number of days and a calendar date can't be carried over to each other.
          const reset = rule.field === 'added' && isRelativeDateOp(op) !== relative;
          change(reset ? { op, value: '', value2: isRelativeDateOp(op) ? 'days' : '' } : { op });
        }}
      >
        {Object.entries(opsFor(rule.field)).map(([op, label]) => (
          <option key={op} value={op}>
            {label}
          </option>
        ))}
      </select>
      <div className="max-sm:col-span-2 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-2 sm:contents">
        {rule.field === 'topTracks' ? (
          <select className="field w-44 flex-1" aria-label={t.rules.value} value={rule.value} onChange={(e) => change({ value: e.target.value })}>
            {Object.entries(TOP_RANGES).map(([range, label]) => (
              <option key={range} value={range}>
                {label}
              </option>
            ))}
          </select>
        ) : (
          <input
            className="field w-44 flex-1"
            aria-label={t.rules.value}
            type={type}
            inputMode={relative || rule.field === 'playCount' ? 'numeric' : undefined}
            list={rule.field === 'artist' ? 'artists' : rule.field === 'genre' ? 'genres' : rule.field === 'country' ? 'countries' : undefined}
            value={rule.value}
            placeholder={relative ? '30' : placeholder(rule.field)}
            onChange={(e) => change({ value: e.target.value })}
          />
        )}
        {relative && (
          <select className="field" aria-label={t.rules.unit} value={rule.value2 || 'days'} onChange={(e) => change({ value2: e.target.value })}>
            {Object.entries(DATE_UNITS).map(([unit, label]) => (
              <option key={unit} value={unit}>
                {label}
              </option>
            ))}
          </select>
        )}
        {rule.op === 'between' && (
          <>
            <span className="text-sm">{t.rules.and}</span>
            <input
              className="field w-36 max-sm:flex-1"
              aria-label={t.rules.endValue}
              type={type}
              inputMode={rule.field === 'playCount' ? 'numeric' : undefined}
              value={rule.value2 ?? ''}
              placeholder={rule.field === 'year' ? '1989' : placeholder(rule.field)}
              onChange={(e) => change({ value2: e.target.value })}
            />
          </>
        )}
        <button type="button" className="btn max-sm:shrink-0" aria-label={t.rules.removeRule} disabled={!removable} onClick={onRemove}>
          −
        </button>
      </div>
      {invalid && <span className="w-full text-xs text-amber-300 max-sm:col-span-2">{FORMAT_HINTS[rule.field]}</span>}
    </div>
  );
}

interface Props {
  match: RuleGroup['match'];
  rules: RuleNode[];
  withPopularity: boolean;
  nested?: boolean;
  onChange(patch: Partial<Pick<RuleGroup, 'match' | 'rules'>>): void;
}

/** The rules of the playlist or of one of its groups, which can nest like in iTunes. */
export function RuleList({ match, rules, withPopularity, nested, onChange }: Props) {
  const replace = (next: RuleNode) => onChange({ rules: rules.map((r) => (r.id === next.id ? next : r)) });
  const remove = (id: string) => onChange({ rules: rules.filter((r) => r.id !== id) });

  return (
    <div className="space-y-3">
      {!nested && !rules.length ? (
        <p className="text-sm text-neutral-400">{t.rules.noRules}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {t.rules.matching}
          <span>
            <select
              className="field"
              aria-label={nested ? t.rules.combineGroup : t.rules.combine}
              value={match}
              onChange={(e) => onChange({ match: e.target.value as RuleGroup['match'] })}
            >
              <option value="all">{t.rules.all}</option>
              <option value="any">{t.rules.any}</option>
            </select>:
          </span>
        </div>
      )}

      {rules.map((rule) =>
        'rules' in rule ? (
          <div key={rule.id} role="group" aria-label={t.rules.group} className="space-y-2 rounded-lg border border-line p-3 max-sm:p-2">
            <RuleList match={rule.match} rules={rule.rules} withPopularity={withPopularity} nested onChange={(patch) => replace({ ...rule, ...patch })} />
            <button type="button" className="btn" onClick={() => remove(rule.id)}>
              {t.rules.removeGroup}
            </button>
          </div>
        ) : (
          <RuleRow
            key={rule.id}
            rule={rule}
            withPopularity={withPopularity}
            removable={!nested || rules.length > 1}
            onChange={replace}
            onRemove={() => remove(rule.id)}
          />
        ),
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => onChange({ rules: [...rules, newRule()] })}>
          {t.rules.addRule}
        </button>
        <button type="button" className="btn" onClick={() => onChange({ rules: [...rules, newGroup(match === 'all' ? 'any' : 'all')] })}>
          {t.rules.addGroup}
        </button>
      </div>
    </div>
  );
}
