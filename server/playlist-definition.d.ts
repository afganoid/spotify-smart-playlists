import type { SmartPlaylist } from '../src/lib/types';

export function text(value: unknown): boolean;
export function isList(list: unknown): list is SmartPlaylist;
