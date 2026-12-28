import { useCallback, useEffect, useRef, useState } from 'react';
import { googleImagesUrl, pastedImage, pickArtwork, readPhotoKeys, renderCover, renderUpload, searchPhotos, textByDefault, writePhotoKeys, type Cover, type CoverMode, type Photo, type PhotoKeys } from '../lib/cover';
import { PhotoResults } from './PhotoResults';
import type { MusicProvider, Track } from '../lib/types';
import { t } from '../lib/i18n';

export interface CoverChoice {
  cover?: Cover;
  busy: boolean;
}

interface Props {
  saved: Cover | null;
  title: string;
  era: string;
  /** Matching tracks; undefined while they are loading. */
  tracks?: Track[];
  /** The tracks could not be loaded. */
  failed: boolean;
  suggestion: string;
  artistImage: MusicProvider['artistImage'];
  /** The playlist already exists, so leaving its cover alone is a choice, and the default one. */
  hasCurrent?: boolean;
  onChange(choice: CoverChoice): void;
}

const MODES: [CoverMode, string][] = [['auto', t.cover.auto], ['photo', t.cover.photo], ['upload', t.cover.upload]];

export function CoverPicker({ saved, title, era, tracks, failed, suggestion, artistImage, hasCurrent, onChange }: Props) {
  const [picked, setMode] = useState<CoverMode | 'current' | undefined>(saved?.mode);
  const mode = picked && (picked !== 'current' || hasCurrent) ? picked : hasCurrent ? 'current' : 'auto';
  const modes = hasCurrent ? [['current', t.cover.current] as const, ...MODES] : MODES;
  const [auto, setAuto] = useState<string>();
  const [photo, setPhoto] = useState<Photo>();
  const [photoImage, setPhotoImage] = useState<string>();
  const [original, setOriginal] = useState(saved?.mode === 'upload' ? saved.original ?? saved.image : undefined);
  const [textChoice, setTextChoice] = useState<boolean>();
  const withText = textChoice ?? textByDefault(saved, original);
  const [query, setQuery] = useState<string | null>(null);
  const [found, setFound] = useState<Awaited<ReturnType<typeof searchPhotos>>>();
  const [keys, setKeys] = useState<PhotoKeys>(readPhotoKeys);
  const latestSearch = useRef(0);
  const [working, setWorking] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const caption = title.trim() || t.cover.newPlaylist;
  const captionKey = JSON.stringify([original, caption, era]);
  const [captioned, setCaptioned] = useState(() =>
    saved?.mode === 'upload' && saved.original ? { key: JSON.stringify([saved.original, caption, era]), image: saved.image } : undefined);
  const upload = !withText ? original : captioned?.key === captionKey ? captioned.image : undefined;

  useEffect(() => {
    setAuto(undefined);
    if (mode !== 'auto' || !tracks) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      pickArtwork(tracks, artistImage)
        .then((urls) => renderCover(urls, caption, era))
        .then(
          (image) => !cancelled && (setAuto(image), setError('')),
          (e: Error) => !cancelled && setError(e.message),
        );
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, tracks, caption, era, artistImage]);

  useEffect(() => {
    setPhotoImage(undefined);
    if (mode !== 'photo' || !photo) return;
    let cancelled = false;
    setWorking(true);
    renderCover([photo.url], caption, era).then(
      (image) => !cancelled && (setPhotoImage(image), setWorking(false)),
      (e: Error) => !cancelled && (setError(e.message), setWorking(false)),
    );
    return () => {
      cancelled = true;
      setWorking(false);
    };
  }, [mode, photo, caption, era]);

  useEffect(() => {
    if (mode !== 'upload' || !withText || !original || captioned?.key === captionKey) return;
    let cancelled = false;
    renderCover([original], caption, era).then(
      (image) => !cancelled && (setCaptioned({ key: captionKey, image }), setError('')),
      (e: Error) => !cancelled && setError(e.message),
    );
    return () => void (cancelled = true);
  }, [mode, withText, original, caption, era, captionKey, captioned]);

  const kept = saved?.mode === mode ? saved.image : undefined;
  const image = mode === 'auto' ? auto : mode === 'photo' ? photoImage ?? (photo ? undefined : kept) : mode === 'upload' ? upload : undefined;
  // The text waits for the tracks, which the period may come from.
  const captioning = mode === 'upload' && withText && Boolean(original) && !error && (!upload || (!tracks && !failed));
  const busy = mode === 'auto' ? !auto && !error && !failed : mode !== 'current' && (working || captioning);
  const credit = mode !== 'photo' ? undefined : photo?.page ?? saved?.credit;

  useEffect(() => {
    const clean = mode === 'upload' && withText ? original : undefined;
    onChange({ busy, cover: mode !== 'current' && image && !busy ? { mode, image, credit, original: clean } : undefined });
  }, [mode, image, busy, credit, withText, original, onChange]);

  const search = useCallback(async () => {
    const turn = ++latestSearch.current;
    setSearching(true);
    setError('');
    try {
      const result = await searchPhotos((query ?? suggestion).trim(), keys);
      if (turn === latestSearch.current) setFound(result);
    } catch (e) {
      if (turn !== latestSearch.current) return;
      setFound(undefined);
      setError((e as Error).message);
    } finally {
      if (turn === latestSearch.current) setSearching(false);
    }
  }, [query, suggestion, keys]);

  const googleQuery = (query ?? suggestion).trim() || title.trim();

  const setKey = (source: keyof PhotoKeys, value: string) => {
    const next = { ...keys, [source]: value };
    writePhotoKeys(next);
    setKeys(next);
  };

  const choose = async (file: File) => {
    setWorking(true);
    setError('');
    try {
      setOriginal(await renderUpload(file));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = pastedImage(e.clipboardData);
      if (!file) return;
      e.preventDefault();
      setMode('upload');
      void choose(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  return (
    <fieldset className="flex flex-wrap items-start gap-4 rounded-xl border border-line bg-panel p-4 max-sm:p-3">
      <legend className="sr-only">{t.cover.title}</legend>
      <div className="flex size-40 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-base text-center text-xs text-neutral-500">
        {image ? <img src={image} alt={t.cover.preview} className="size-full object-cover" /> : busy ? t.cover.generating : t.cover.none}
      </div>
      <div className="min-w-60 flex-1 space-y-3">
        <p className="text-sm font-bold">{t.cover.title}</p>
        <div className="flex flex-wrap gap-2">
          {modes.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value} className={mode === value ? 'btn-primary' : 'btn'} onClick={() => (setMode(value), setError(''))}>
              {label}
            </button>
          ))}
        </div>
        {mode === 'current' && <p className="text-xs text-neutral-500">{t.cover.currentNote}</p>}
        {mode === 'auto' && <p className="text-xs text-neutral-500">{t.cover.autoNote}</p>}
        {mode === 'photo' && (
          <>
            <div className="flex flex-wrap gap-2">
              <input
                className="field flex-1"
                aria-label={t.cover.searchPhotos}
                value={query ?? suggestion}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  void search();
                }}
              />
              <button type="button" className="btn" disabled={searching || !(query ?? suggestion).trim()} onClick={() => void search()}>
                {searching ? t.cover.searching : t.cover.search}
              </button>
              {googleQuery && (
                <a className="btn" href={googleImagesUrl(googleQuery)} target="_blank" rel="noopener noreferrer">
                  {t.cover.google}
                </a>
              )}
            </div>
            <p className="text-xs text-neutral-500">{t.cover.googleNote}</p>
            {found && <PhotoResults {...found} keys={keys} selected={photo?.url} onSelect={(p) => (setPhoto(p), setError(''))} />}
            <p className="text-xs text-neutral-500">
              {t.cover.licence}{' '}
              {credit && <a className="underline" href={credit} target="_blank" rel="noopener noreferrer">{t.cover.seeLicence}</a>}
              {photo?.by && ` (${photo.by})`}
            </p>
            <details className="text-xs text-neutral-500">
              <summary className="cursor-pointer">{t.cover.moreSources}</summary>
              <div className="mt-2 space-y-2">
                {([['unsplash', 'Unsplash Access Key'], ['pexels', 'Pexels API Key']] as const).map(([source, label]) => (
                  <input
                    key={source}
                    type="password"
                    autoComplete="off"
                    className="field w-full"
                    aria-label={label}
                    placeholder={label}
                    value={keys[source] ?? ''}
                    onChange={(e) => setKey(source, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      void search();
                    }}
                  />
                ))}
                <p>{t.cover.keyNote}</p>
              </div>
            </details>
          </>
        )}
        {mode === 'upload' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              accept="image/*"
              aria-label={t.cover.imageFile}
              className="max-w-full text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void choose(file);
              }}
            />
            <button type="button" className="btn" onClick={() => (setOriginal(undefined), setMode('auto'))}>
              {t.cover.backToAuto}
            </button>
            <label className="flex basis-full items-center gap-2 text-sm">
              <input type="checkbox" checked={withText} onChange={(e) => (setTextChoice(e.target.checked), setError(''))} />
              {t.cover.showText}
            </label>
            <p className="basis-full text-xs text-neutral-500">{t.cover.pasteNote}</p>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      </div>
    </fieldset>
  );
}
