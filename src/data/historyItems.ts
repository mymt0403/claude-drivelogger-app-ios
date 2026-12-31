import { placeLabel } from '../domain/historyQuery';
import type { HistoryItem } from '../domain/historyQuery';
import type { HistoryRow } from './appDatabase';
import { adoptedEnd } from './trackRepository';

/** DB の行を、編集を反映した一覧の1件に直す。 */
export function toHistoryItem({ recording: r, summary: s, excluded }: HistoryRow): HistoryItem {
  return {
    id: r.id,
    startedUtcMs: r.started_utc_ms + (s?.start_offset_ms ?? 0),
    endedUtcMs: adoptedEnd(r, s?.end_offset_ms ?? null),
    distanceM: s?.distance_m ?? null,
    activeMs: s?.active_ms ?? null,
    origin: s && placeLabel(s.origin_name, s.origin_lat, s.origin_lon),
    destination: s && placeLabel(s.destination_name, s.destination_lat, s.destination_lon),
    excluded,
  };
}
