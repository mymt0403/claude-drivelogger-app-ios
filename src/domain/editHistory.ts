import type { ExcludedSection } from './models';

/**
 * 編集の種類。名前をそのままDBに保存する。
 *
 * exclude は区間の削除。start は開始地点の変更で、from と to は同じ連番になる。
 * start は新しく作らないが、Android 版の以前の記録とバックアップのために読む。
 */
export type EditKind = 'exclude' | 'start';

export interface TrackEdit {
  readonly id: number;
  readonly kind: EditKind;
  readonly section: ExcludedSection;
  readonly reverted: boolean;
}

export const activeExclusions = (edits: readonly TrackEdit[]) =>
  edits.filter((e) => !e.reverted && e.kind === 'exclude').map((e) => e.section);

/** 採用中の開始地点の連番。変更していなければ null。 */
export const activeStartSeq = (edits: readonly TrackEdit[]) =>
  edits.findLast((e) => !e.reverted && e.kind === 'start')?.section.fromSeq ?? null;
