export type SqlValue = string | number | null;
export type Row = Record<string, SqlValue>;

/** SQLite の部品との境目。アプリでは expo-sqlite、テストでは Node.js の SQLite を使う。 */
export interface Driver {
  exec(sql: string): Promise<void>;
  run(sql: string, params: SqlValue[]): Promise<{ changes: number }>;
  all(sql: string, params: SqlValue[]): Promise<Row[]>;
  close(): Promise<void>;
}

/** SQL を実行する相手。トランザクションの中では、必ず引数で渡されたものを使う。 */
export interface Session {
  exec(sql: string): Promise<void>;
  run(sql: string, ...params: SqlValue[]): Promise<number>;
  all<T = Row>(sql: string, ...params: SqlValue[]): Promise<T[]>;
  /** 途中で失敗したら全体を戻す。すでにトランザクションの中なら、そのまま続ける。 */
  transaction<T>(body: (tx: Session) => Promise<T>): Promise<T>;
}

/**
 * 1つの接続を順番に使う。
 *
 * expo-sqlite は、トランザクションの途中に別の処理の SQL が混ざるのを防がない。
 * そのため、トランザクションが終わるまで、ほかの処理をここで待たせる。
 */
export class Database implements Session {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly driver: Driver) {}

  /** 書き込みの後に呼ばれる。戻り値を呼ぶと解除する。 */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(): void {
    this.listeners.forEach((l) => l());
  }

  exec(sql: string) {
    return this.exclusive((s) => s.exec(sql));
  }

  run(sql: string, ...params: SqlValue[]) {
    return this.exclusive((s) => s.run(sql, ...params));
  }

  all<T = Row>(sql: string, ...params: SqlValue[]) {
    return this.exclusive((s) => s.all<T>(sql, ...params));
  }

  transaction<T>(body: (tx: Session) => Promise<T>) {
    return this.exclusive((s) => s.transaction(body));
  }

  /** body が終わるまで、ほかの処理を待たせる。 */
  exclusive<T>(body: (s: Session) => Promise<T>): Promise<T> {
    const result = this.tail.then(() => body(this.session(false)));
    this.tail = result.catch(() => {});
    return result;
  }

  close() {
    return this.exclusive(() => this.driver.close());
  }

  private session(inTransaction: boolean): Session {
    const { driver } = this;
    return {
      exec: (sql) => driver.exec(sql),
      run: async (sql, ...params) => (await driver.run(sql, params)).changes,
      all: async <T>(sql: string, ...params: SqlValue[]) =>
        (await driver.all(sql, params)) as T[],
      transaction: async (body) => {
        const inner = this.session(true);
        if (inTransaction) return body(inner);
        await driver.exec('BEGIN IMMEDIATE');
        try {
          const value = await body(inner);
          await driver.exec('COMMIT');
          return value;
        } catch (e) {
          // 容量不足などでは SQLite が先に取り消しており、ROLLBACK は失敗する。
          await driver.exec('ROLLBACK').catch(() => {});
          throw e;
        }
      },
    };
  }
}
