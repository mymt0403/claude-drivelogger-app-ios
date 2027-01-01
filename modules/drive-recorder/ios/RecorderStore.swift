import ExpoModulesCore
import Foundation
import SQLite3

/// 一時保管にある1件の記録。elapsed は、端末の再起動がない限り戻らない時計で測る。
struct StoredSession {
  var id: String
  /// recording / paused / finished。動いていない記録の「中断」は、読み出す時に判断する。
  var state: String
  var startedUtcMs: Double
  var endedUtcMs: Double?
  var utcOffsetMinutes: Int
  /// 経過時間 0 に当たる、単調時計の値。
  var originMs: Double
  /// 最後に動作を確認できた経過時間。
  var lastAliveMs: Double
  var lastSeq: Int
  var config: RecorderConfig
}

func recorderError(_ code: String, _ description: String) -> Exception {
  Exception(name: "DriveRecorderException", description: description, code: code)
}

/// 受信した位置情報の一時保管。アプリ本体のDBへ移し終えた分から消す。
final class RecorderStore {
  private var db: OpaquePointer?
  private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

  /// 画面のロック中も書け、iCloud のバックアップに含まれないフォルダ。
  static func directory() throws -> URL {
    let files = FileManager.default
    var url = try files
      .url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("drivelogger", isDirectory: true)
    try files.createDirectory(
      at: url,
      withIntermediateDirectories: true,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    )
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try url.setResourceValues(values)
    return url
  }

  init() throws {
    let path = try Self.directory().appendingPathComponent("recorder.db").path
    let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
      | SQLITE_OPEN_FILEPROTECTION_COMPLETEUNTILFIRSTUSERAUTHENTICATION
    guard sqlite3_open_v2(path, &db, flags, nil) == SQLITE_OK else {
      let error = failure()
      sqlite3_close(db)
      throw error
    }
    do {
      // 移し終えた位置情報を、ファイルの空き領域にも残さない。
      try exec("PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA journal_mode = TRUNCATE;")
      try exec("""
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY, state TEXT NOT NULL, started_utc_ms REAL NOT NULL,
          ended_utc_ms REAL, utc_offset_minutes INTEGER NOT NULL, origin_ms REAL NOT NULL,
          last_alive_ms REAL NOT NULL, last_seq INTEGER NOT NULL, interval_mode TEXT NOT NULL,
          interval_value INTEGER NOT NULL, accuracy_mode TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS fixes (
          session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
          seq INTEGER NOT NULL, time_utc_ms REAL NOT NULL, elapsed_ms REAL NOT NULL,
          lat REAL NOT NULL, lon REAL NOT NULL, speed REAL, speed_accuracy REAL,
          altitude REAL, vertical_accuracy REAL, horizontal_accuracy REAL,
          PRIMARY KEY (session_id, seq));
        CREATE TABLE IF NOT EXISTS breaks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
          kind TEXT NOT NULL, start_ms REAL NOT NULL, end_ms REAL);
        """)
    } catch {
      sqlite3_close(db)
      throw error
    }
  }

  deinit {
    sqlite3_close(db)
  }

  // MARK: - 書き込み

  func insert(_ s: StoredSession) throws {
    try run(
      "INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      s.id, s.state, s.startedUtcMs, s.endedUtcMs, s.utcOffsetMinutes, s.originMs,
      s.lastAliveMs, s.lastSeq, s.config.intervalMode, s.config.intervalValue, s.config.accuracyMode
    )
  }

  /// 状態と時刻を保存する。closeAt で続いている中断を閉じ、opening で新しい中断を加える。
  func update(_ s: StoredSession, closeAt: Double? = nil, opening: BreakRecord? = nil) throws {
    try transaction {
      try run(
        "UPDATE sessions SET state = ?, ended_utc_ms = ?, origin_ms = ?, last_alive_ms = ?, last_seq = ? WHERE id = ?",
        s.state, s.endedUtcMs, s.originMs, s.lastAliveMs, s.lastSeq, s.id
      )
      if let closeAt {
        try run(
          "UPDATE breaks SET end_ms = max(start_ms, ?) WHERE session_id = ? AND end_ms IS NULL",
          closeAt, s.id
        )
      }
      if let opening {
        try run(
          "INSERT INTO breaks (session_id, kind, start_ms, end_ms) VALUES (?, ?, ?, ?)",
          s.id, opening.kind, opening.startMs, opening.endMs
        )
      }
    }
  }

  /// 点と最後の連番を、必ず一緒に保存する。
  func append(_ fixes: [FixRecord], to s: StoredSession) throws {
    try transaction {
      for f in fixes {
        try run(
          "INSERT INTO fixes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          s.id, f.seq, f.timeUtcMs, f.elapsedMs, f.lat, f.lon, f.speedMps, f.speedAccuracyMps,
          f.altitudeM, f.verticalAccuracyM, f.horizontalAccuracyM
        )
      }
      try run(
        "UPDATE sessions SET last_alive_ms = ?, last_seq = ? WHERE id = ?",
        s.lastAliveMs, s.lastSeq, s.id
      )
    }
  }

  func touch(_ id: String, aliveMs: Double) throws {
    try run("UPDATE sessions SET last_alive_ms = ? WHERE id = ?", aliveMs, id)
  }

  func acknowledge(_ id: String, upTo seq: Int) throws {
    try run("DELETE FROM fixes WHERE session_id = ? AND seq <= ?", id, seq)
  }

  func deleteFinished(_ id: String) throws {
    try run("DELETE FROM sessions WHERE id = ? AND state = 'finished'", id)
  }

  // MARK: - 読み出し

  func sessions() throws -> [StoredSession] {
    try query("SELECT * FROM sessions ORDER BY started_utc_ms") { row in
      let config = RecorderConfig()
      config.intervalMode = row.text(8)
      config.intervalValue = row.int(9)
      config.accuracyMode = row.text(10)
      return StoredSession(
        id: row.text(0), state: row.text(1), startedUtcMs: row.double(2) ?? 0,
        endedUtcMs: row.double(3), utcOffsetMinutes: row.int(4), originMs: row.double(5) ?? 0,
        lastAliveMs: row.double(6) ?? 0, lastSeq: row.int(7), config: config
      )
    }
  }

  func fixes(_ id: String, after seq: Int, limit: Int) throws -> [FixRecord] {
    try query(
      "SELECT * FROM fixes WHERE session_id = ? AND seq > ? ORDER BY seq LIMIT ?", id, seq, limit
    ) { row in
      let f = FixRecord()
      f.seq = row.int(1)
      f.timeUtcMs = row.double(2) ?? 0
      f.elapsedMs = row.double(3) ?? 0
      f.lat = row.double(4) ?? 0
      f.lon = row.double(5) ?? 0
      f.speedMps = row.double(6)
      f.speedAccuracyMps = row.double(7)
      f.altitudeM = row.double(8)
      f.verticalAccuracyM = row.double(9)
      f.horizontalAccuracyM = row.double(10)
      return f
    }
  }

  func breaks(_ id: String) throws -> [BreakRecord] {
    try query(
      "SELECT kind, start_ms, end_ms FROM breaks WHERE session_id = ? ORDER BY start_ms, id", id
    ) { row in
      let b = BreakRecord()
      b.kind = row.text(0)
      b.startMs = row.double(1) ?? 0
      b.endMs = row.double(2)
      return b
    }
  }

  // MARK: - SQLite

  private struct ResultRow {
    let statement: OpaquePointer?

    func int(_ i: Int32) -> Int { Int(sqlite3_column_int64(statement, i)) }
    func text(_ i: Int32) -> String {
      sqlite3_column_text(statement, i).map { String(cString: $0) } ?? ""
    }
    func double(_ i: Int32) -> Double? {
      sqlite3_column_type(statement, i) == SQLITE_NULL ? nil : sqlite3_column_double(statement, i)
    }
  }

  private func failure() -> Exception {
    recorderError("storage", db.map { String(cString: sqlite3_errmsg($0)) } ?? "DBを開けない")
  }

  private func exec(_ sql: String) throws {
    guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw failure() }
  }

  private func transaction(_ body: () throws -> Void) throws {
    try exec("BEGIN IMMEDIATE")
    do {
      try body()
      try exec("COMMIT")
    } catch {
      // 容量不足では SQLite が先に取り消していることがあり、その場合の失敗は無視する。
      try? exec("ROLLBACK")
      throw error
    }
  }

  private func run(_ sql: String, _ values: Any?...) throws {
    let statement = try prepare(sql, values)
    defer { sqlite3_finalize(statement) }
    guard sqlite3_step(statement) == SQLITE_DONE else { throw failure() }
  }

  private func query<T>(
    _ sql: String, _ values: Any?..., read: (ResultRow) -> T
  ) throws -> [T] {
    let statement = try prepare(sql, values)
    defer { sqlite3_finalize(statement) }
    var rows: [T] = []
    while true {
      switch sqlite3_step(statement) {
      case SQLITE_ROW: rows.append(read(ResultRow(statement: statement)))
      case SQLITE_DONE: return rows
      default: throw failure()
      }
    }
  }

  private func prepare(_ sql: String, _ values: [Any?]) throws -> OpaquePointer? {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { throw failure() }
    for (i, value) in values.enumerated() {
      let at = Int32(i + 1)
      let result: Int32
      switch value {
      case let v as String: result = sqlite3_bind_text(statement, at, v, -1, transient)
      case let v as Int: result = sqlite3_bind_int64(statement, at, Int64(v))
      case let v as Double: result = sqlite3_bind_double(statement, at, v)
      default: result = sqlite3_bind_null(statement, at)
      }
      guard result == SQLITE_OK else {
        let error = failure()
        sqlite3_finalize(statement)
        throw error
      }
    }
    return statement
  }
}
