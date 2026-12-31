import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { AppDatabase, insertPoint, insertRecording } from '../../src/data/appDatabase';
import type { Driver, Row } from '../../src/data/db';
import type { ExportFiles } from '../../src/data/exportService';
import { metersPerDegree, point, range } from '../helpers';

export function nodeDriver(file: string): Driver {
  const db = new DatabaseSync(file);
  return {
    exec: async (sql) => db.exec(sql),
    run: async (sql, params) => ({ changes: Number(db.prepare(sql).run(...params).changes) }),
    all: async (sql, params) => db.prepare(sql).all(...params) as Row[],
    close: async () => db.close(),
  };
}

/** テストごとの作業フォルダ。開いたDBも一緒に片付ける。 */
export class Workspace {
  readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drivelogger-ios-'));
  private readonly opened: AppDatabase[] = [];

  file(name: string): string {
    return path.join(this.dir, name);
  }

  async open(name: string): Promise<AppDatabase> {
    const db = await AppDatabase.open(nodeDriver(this.file(name)));
    this.opened.push(db);
    return db;
  }

  files(name: string): ExportFiles {
    const dir = this.file(name);
    return {
      clear: async () => fs.rmSync(dir, { recursive: true, force: true }),
      pathOf: (n) => path.join(dir, n),
      append: async (n, text) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, n), text);
      },
      readHead: async (p, length) =>
        fs.readFileSync(p).subarray(0, length).toString('latin1'),
    };
  }

  async dispose(): Promise<void> {
    for (const db of this.opened) await db.sql.close().catch(() => {});
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

export const startedUtcMs = 1700000000000;

/** 毎秒10mで北上する架空の記録を保存する。 */
export async function addRecording(
  db: AppDatabase,
  id: string,
  { seconds = 100, finished = true }: { seconds?: number; finished?: boolean } = {},
): Promise<void> {
  await db.write(async (tx) => {
    await insertRecording(tx, {
      id,
      started_utc_ms: startedUtcMs,
      ended_utc_ms: startedUtcMs + seconds * 1000,
      utc_offset_minutes: 540,
      elapsed_ms: seconds * 1000,
      finished: finished ? 1 : 0,
      interval_mode: 'time',
      interval_value: 1,
      accuracy_mode: 'high',
      altitude_datum: 'msl',
      format_version: 1,
      detected_utc_ms: null,
      operated_utc_ms: null,
      split_from_id: null,
      split_seq: null,
      split_offset_ms: null,
      split_utc_ms: null,
    });
    for (const p of range(1, seconds, (i) => point(i, i, i * 10, { speedMps: 10, altitudeM: 50 }))) {
      await insertPoint(tx, id, p);
    }
  });
}

/** 緯度35.005度を境に、南北の市に分けた架空の地名。 */
export const testPlace = async (lat: number) =>
  lat < 35 + 500 / metersPerDegree ? '架空県南市' : '架空県北市';
