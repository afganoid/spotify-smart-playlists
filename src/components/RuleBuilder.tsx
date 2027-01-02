import { useEffect, useMemo, useState } from 'react';
import { eraLabel, readCover, suggestedSearch, type Cover } from '../lib/cover';
import { SpotifyError } from '../lib/errors';
import { LIMIT_UNITS, SORT_LABELS } from '../lib/labels';
import { attachPlayCounts, type PlayHistory } from '../lib/plays';
import { completeRules, evaluate, isRuleComplete, parseLimit, ruleNeeds } from '../lib/rules';
import { countryName } from '../lib/countries';
import { readsFrom, readSources } from '../lib/sync';
import { isMergedPlaylist, MAX_SOURCES, sourceIds, type LimitUnit, type MusicProvider, type PlaylistInfo, type SmartPlaylist, type SortKey, type Track, type RuleNode } from '../lib/types';
import { HelpTip } from './HelpTip';
import { MergedIcon } from './MergedIcon';
import { CoverPicker, type CoverChoice } from './CoverPicker';
import { PlaylistCombobox } from './PlaylistCombobox';
import { newRule, RuleList } from './RuleList';
import { TrackTable } from './TrackTable';
import { t } from '../lib/i18n';

interface Props {
  initial?: SmartPlaylist;
  sources: PlaylistInfo[];
  /** Existing playlists a new rule can be put on. */
  targets?: PlaylistInfo[];
  /** The one of them the editor was opened from. */
  attach?: PlaylistInfo;
  /** The other rules: a list filled from this one can't also feed it. */
  smart?: SmartPlaylist[];
  provider: MusicProvider;
  playCounts?: PlayHistory['counts'];
  playCountsError?: string;
  paused?: boolean;
  onLoadError?(error: unknown): void;
  revision: number;
  withPopularity: boolean;
  onSave(list: SmartPlaylist, cover?: Cover): void;
  onCancel(): void;
}

const hasValue = (rule: RuleNode): boolean =>
  'rules' in rule ? rule.rules.some(hasValue) : Boolean(rule.value.trim() || (rule.op === 'between' && rule.value2?.trim()));

export function RuleBuilder({ initial, sources, targets = [], attach, smart = [], provider, playCounts, playCountsError, paused, onLoadError, revision, withPopularity, onSave, onCancel }: Props) {
  const [list, setList] = useState<SmartPlaylist>(
    () =>
      initial ?? {
        id: crypto.randomUUID(),
        name: attach?.name ?? '',
        ...(attach && { targetId: attach.id, keepExistingTracks: true }),
        sourceId: sources.find((s) => s.id !== attach?.id)?.id ?? '',
        match: 'all',
        rules: [newRule()],
        sort: 'source',
        limit: null,
      },
  );
  const [loaded, setLoaded] = useState<{ id: string; tracks: Track[]; error?: string } | null>(null);
  const [enriched, setEnriched] = useState<{ from: object; needs: string; tracks: Track[]; error?: string } | null>(null);
  const [savedCover] = useState(() => (initial ? readCover(initial.id) : null));
  const [{ cover, busy: coverBusy }, setCover] = useState<CoverChoice>({ busy: false });
  const change = (patch: Partial<SmartPlaylist>) => setList((l) => ({ ...l, ...patch }));
  // Kept as typed: "0." on the way to "0.5" is not a limit yet.
  const [limitText, setLimitText] = useState(() => String(list.limit ?? ''));
  const changeLimit = (raw: string, limitUnit: LimitUnit = 'tracks') => {
    const limit = parseLimit(raw, limitUnit);
    setLimitText(limitUnit === 'tracks' && limit ? String(limit) : raw);
    change({ limit, limitUnit });
  };
  // Set aside while combining, so that unticking brings them back.
  const [setAside, setSetAside] = useState<RuleNode[]>([]);
  const merged = isMergedPlaylist(list);
  const toggleMerged = (on: boolean) => {
    if (on) setSetAside(list.rules);
    // The choice to keep tracks goes with the box, unless the list had it without combining.
    const drop = !on && (initial ? initial.keepExistingTracks === undefined : !list.targetId);
    change({ rules: on ? [] : setAside.length ? setAside : [newRule()], ...(drop && { keepExistingTracks: undefined }) });
  };
  const ids = sourceIds(list);
  const sourceKey = ids.join();
  const others = smart.filter((s) => s.id !== list.id);
  const allowed = list.targetId ? sources.filter((s) => !readsFrom(others, s.id, list.targetId!)) : sources;
  const unchosen = allowed.filter((s) => !ids.includes(s.id));
  const changeSources = ([sourceId, ...extra]: string[]) => change({ sourceId, extraSourceIds: extra.length ? extra : undefined });
  // Reloads the preview when a source list changes while the editor is open.
  const version = ids
    .map((id) => sources.find((s) => s.id === id))
    .map((s) => `${s?.total}:${s?.snapshotId}`)
    .join();

  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    const id = sourceKey;
    readSources(provider, id.split(',')).then(
      (tracks) => !cancelled && setLoaded({ id, tracks }),
      (e: Error) => {
        if (cancelled) return;
        if (onLoadError && e instanceof SpotifyError && (e.code === 'auth_expired' || e.code === 'rate_limited' || e.code === 'invalid_client')) onLoadError(e);
        else setLoaded({ id, tracks: [], error: e.message });
      },
    );
    return () => void (cancelled = true);
  }, [sourceKey, provider, version, paused, onLoadError, revision]);

  const raw = loaded?.id === sourceKey ? loaded : null;
  const needed = ruleNeeds(list.rules, list.sort);
  const needs = needed.genre || needed.country || needed.ranges.length || (needed.playCount && !playCounts) ? JSON.stringify(needed) : '';
  const enriching = Boolean(needs && provider.enrich && raw && !raw.error);

  useEffect(() => {
    if (!enriching || !raw || !provider.enrich) return;
    let cancelled = false;
    provider.enrich(raw.tracks, list.rules, list.sort).then(
      (tracks) => !cancelled && setEnriched({ from: raw, needs, tracks }),
      (e: Error) => {
        if (cancelled) return;
        if (onLoadError && e instanceof SpotifyError && (e.code === 'auth_expired' || e.code === 'rate_limited' || e.code === 'invalid_client')) onLoadError(e);
        else setEnriched({ from: raw, needs, tracks: [], error: e.message });
      },
    );
    return () => void (cancelled = true);
  }, [raw, needs, enriching, provider, onLoadError]);

  const source = !enriching ? raw : enriched?.from === raw && enriched?.needs === needs ? enriched : null;
  const hasRuleValue = list.rules.some(hasValue);
  const complete = list.rules.every(isRuleComplete);
  // With no rules at all every track matches; rules still being typed match nothing yet.
  const typing = list.rules.length > 0 && !hasRuleValue;
  const previewError = needed.playCount ? playCountsError ?? source?.error : source?.error;
  const preview = useMemo(() => {
    if (previewError || !source) return [];
    const tracks = needed.playCount && playCounts ? attachPlayCounts(source.tracks, playCounts) : source.tracks;
    const rules = completeRules(list.rules);
    return list.rules.length && !rules.length ? [] : evaluate(tracks, { ...list, rules });
  }, [source, list, needed.playCount, playCounts, previewError]);
  const artists = useMemo(() => [...new Set(source?.tracks.flatMap((t) => t.artists))].sort(), [source]);
  const genres = useMemo(() => [...new Set(source?.tracks.flatMap((t) => t.genres ?? []))].sort(), [source]);
  const countries = useMemo(() => [...new Set(source?.tracks.flatMap((t) => t.artistCountries ?? []))].map(countryName).sort(), [source]);
  const hasSource = ids.every((id) => allowed.some((s) => s.id === id));
  const onExisting = list.keepExistingTracks !== undefined;
  const chooseTarget = (id: string) => {
    const target = targets.find((t) => t.id === id);
    setList((l) => {
      const kept = sourceIds(l).filter((source) => source !== id);
      const [sourceId = sources.find((s) => s.id !== id)?.id ?? '', ...extra] = kept;
      const previous = targets.find((t) => t.id === l.targetId)?.name;
      return {
        ...l,
        name: !l.name || l.name === previous ? target?.name ?? '' : l.name,
        targetId: target?.id,
        keepExistingTracks: target ? true : undefined,
        sourceId,
        extraSourceIds: extra.length ? extra : undefined,
      };
    });
  };
  const badLimit = limitText !== '' && parseLimit(limitText, list.limitUnit) === null;
  const valid = complete && list.name.trim() !== '' && hasSource && !badLimit;
  const era = eraLabel({ match: list.match, rules: completeRules(list.rules) }, preview);
  const focusName = typeof window !== 'undefined' && window.matchMedia('(min-width: 64rem)').matches;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !coverBusy) onSave({ ...list, name: list.name.trim() }, cover);
      }}
    >
      <h2 className="text-2xl font-bold">{initial ? t.builder.editTitle : t.builder.newTitle}</h2>
      <div className="space-y-4 rounded-xl border border-line bg-panel p-4 max-sm:space-y-3 max-sm:p-3">
        <div className="flex flex-wrap gap-4 max-sm:flex-col">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-neutral-400">
            {t.builder.name}
            <input className="field" value={list.name} onChange={(e) => change({ name: e.target.value })} placeholder={t.builder.namePlaceholder} autoFocus={focusName} />
          </label>
          <div className="flex min-w-0 flex-1 flex-col gap-2 text-xs text-neutral-400">
            {ids.map((id, index) => {
              const label = index ? t.builder.sourceN(index + 1) : t.builder.source;
              return (
                <div key={index} className="flex items-end gap-2">
                  <PlaylistCombobox
                    label={label}
                    value={id}
                    options={allowed}
                    disabled={ids.filter((other) => other !== id)}
                    onChange={(next) => changeSources(ids.map((old, i) => (i === index ? next : old)))}
                  />
                  {index > 0 && (
                    <button type="button" className="btn" aria-label={t.builder.removeSource(label)} onClick={() => changeSources(ids.filter((_, i) => i !== index))}>
                      −
                    </button>
                  )}
                </div>
              );
            })}
            {ids.length < MAX_SOURCES && unchosen.length > 0 && (
              <button type="button" className="btn self-start" onClick={() => changeSources([...ids, unchosen[0].id])}>
                {t.builder.addSource}
              </button>
            )}
          </div>
        </div>

        {!initial && targets.length > 0 && (
          <label className="flex flex-col gap-1 text-xs text-neutral-400">
            {t.builder.target}
            <select className="field" value={list.targetId ?? ''} onChange={(e) => chooseTarget(e.target.value)}>
              <option value="">{t.builder.newPlaylist}</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.total})
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-start gap-2 border-t border-line pt-4 text-sm">
          <input type="checkbox" className="mt-1" checked={merged} onChange={(e) => toggleMerged(e.target.checked)} />
          <MergedIcon className="mt-0.5 size-4" />
          {t.merged.toggle}
        </label>
        {merged ? (
          <p className="text-sm text-neutral-400">{t.merged.note}</p>
        ) : (
          <RuleList match={list.match} rules={list.rules} withPopularity={withPopularity} onChange={change} />
        )}
        {(merged || onExisting) && (
          <div className="space-y-1">
            <div className="relative flex items-start gap-2 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={Boolean(list.keepExistingTracks)} onChange={(e) => change({ keepExistingTracks: e.target.checked })} />
                {t.builder.keepTracks}
              </label>
              <HelpTip label={t.builder.keepHelpLabel} text={t.builder.keepHelp} />
            </div>
            <p className={`text-xs ${list.keepExistingTracks || !list.targetId ? 'text-neutral-500' : 'text-amber-300'}`}>
              {merged
                ? list.keepExistingTracks ? t.merged.keepNote : t.merged.mirrorNote
                : list.keepExistingTracks ? t.builder.keepNote : t.builder.mirrorNote}
              {list.targetId && ` ${t.builder.nameNote}`}
            </p>
          </div>
        )}
        <datalist id="genres">
          {genres.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <datalist id="countries">
          {countries.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <datalist id="artists">
          {artists.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
          {t.builder.sortBy}
          <select className="field max-sm:w-full" aria-label={t.builder.order} value={list.sort} onChange={(e) => change({ sort: e.target.value as SortKey })}>
            {Object.entries(SORT_LABELS)
              .filter(([key]) => withPopularity || key !== 'popularity')
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
          <span className="sm:ml-3">{t.builder.limitTo}</span>
          <input
            className="field w-24"
            type="number"
            min={(list.limitUnit ?? 'tracks') === 'tracks' ? 1 : 0}
            step={(list.limitUnit ?? 'tracks') === 'tracks' ? 1 : 'any'}
            aria-label={t.builder.limit}
            aria-invalid={badLimit}
            placeholder={t.builder.noLimit}
            value={limitText}
            onChange={(e) => changeLimit(e.target.value, list.limitUnit)}
          />
          <select className="field" aria-label={t.builder.limitUnit} value={list.limitUnit ?? 'tracks'} onChange={(e) => changeLimit(limitText, e.target.value as LimitUnit)}>
            {Object.entries(LIMIT_UNITS).map(([unit, label]) => (
              <option key={unit} value={unit}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-neutral-500">
          {t.builder.yearNote}
        </p>
        {needed.genre && (
          <p className="text-xs text-neutral-500">
            {t.builder.genreNote}
          </p>
        )}
        {needed.country && (
          <p className="text-xs text-neutral-500">
            {t.builder.countryNote}
          </p>
        )}
        {needed.ranges.length > 0 && (
          <p className="text-xs text-neutral-500">{t.builder.topNote}</p>
        )}
      </div>

      <CoverPicker
        saved={savedCover}
        title={list.name}
        era={era}
        tracks={source && !previewError ? preview : undefined}
        failed={Boolean(previewError || paused)}
        suggestion={suggestedSearch(list)}
        artistImage={provider.artistImage}
        hasCurrent={onExisting && Boolean(list.targetId)}
        onChange={setCover}
      />

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={!valid || coverBusy}>
          {initial ? t.builder.saveChanges : t.builder.create}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t.cancel}
        </button>
        {!valid && (
          <span className="text-sm text-neutral-400">
            {!hasSource
              ? t.builder.needSource
              : badLimit
                ? t.builder.badLimit((list.limitUnit ?? 'tracks') === 'tracks')
              : typing && !list.name.trim()
                ? t.builder.needAll
                : complete
                  ? t.builder.needName
                  : t.builder.needRules}
          </span>
        )}
        <span className="text-sm text-neutral-400" role="status">
          {previewError ?? (source ? !typing && t.builder.preview(preview.length, source.tracks.length) : (raw ? t.builder.lookingUp : ids.length > 1 ? t.builder.loadingSources : t.builder.loadingSource))}
        </span>
      </div>
      {(source || typing) && (
        <TrackTable
          tracks={preview}
          provider={provider}
          playCounts={playCounts}
          withPopularity={withPopularity}
          withAdded
          emptyMessage={typing ? t.builder.typeValue : undefined}
        />
      )}
    </form>
  );
}
