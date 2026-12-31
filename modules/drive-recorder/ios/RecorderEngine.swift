import CoreLocation
import ExpoModulesCore
import Foundation

/// 記録の本体。画面とは独立して位置情報を受信し、間引かずに一時保管へ書く。
/// すべてメインスレッドから呼ぶ。位置情報の通知も、作成したメインスレッドに届く。
final class RecorderEngine: NSObject, CLLocationManagerDelegate {
  static let shared = RecorderEngine()

  private static let tickSeconds = 5.0
  /// これより長く動作を確認できなければ、アプリが終了していた区間として残す。
  private static let lostMs = 10_000.0

  private let manager = CLLocationManager()
  private var store: RecorderStore?
  /// このプロセスで動作中の記録。nil なのに未終了の記録があれば「中断」とみなす。
  private var active: StoredSession?
  private var latest: FixRecord?
  private var receivingFromMs = 0.0
  private var writeFailed = false
  private var servicesEnabled = true
  private var ticker: Timer?
  /// iOS 17 以上で、アプリが裏に回った後も受信を続けるための印（CLBackgroundActivitySession）。
  private var backgroundActivity: Any?
  private var permissionWaiters: [(StatusRecord) -> Void] = []

  private override init() {
    super.init()
    manager.delegate = self
    manager.activityType = .automotiveNavigation
    manager.distanceFilter = kCLDistanceFilterNone
    manager.pausesLocationUpdatesAutomatically = false
    checkServices()
  }

  func openStore() throws -> RecorderStore {
    if let store { return store }
    let opened = try RecorderStore()
    store = opened
    return opened
  }

  // MARK: - 権限

  func status() -> StatusRecord {
    let s = StatusRecord()
    switch manager.authorizationStatus {
    case .authorizedAlways, .authorizedWhenInUse: s.permission = "granted"
    case .notDetermined: s.permission = "notDetermined"
    default: s.permission = "denied"
    }
    s.precise = manager.accuracyAuthorization == .fullAccuracy
    s.servicesEnabled = servicesEnabled
    return s
  }

  /// まだ決めていなければ許可画面を出し、利用者が選んだ後に結果を返す。
  func requestPermission(_ completion: @escaping (StatusRecord) -> Void) {
    guard manager.authorizationStatus == .notDetermined else { return completion(status()) }
    permissionWaiters.append(completion)
    manager.requestWhenInUseAuthorization()
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    checkServices()
    guard manager.authorizationStatus != .notDetermined else { return }
    let waiters = permissionWaiters
    permissionWaiters = []
    waiters.forEach { $0(status()) }
    // 記録中に許可が戻ったら、受信をやり直す。
    if active?.state == "recording", isAllowed { manager.startUpdatingLocation() }
  }

  private var isAllowed: Bool {
    [.authorizedAlways, .authorizedWhenInUse].contains(manager.authorizationStatus)
  }

  /// メインスレッドで調べると画面が止まることがあるため、別のスレッドで調べる。
  private func checkServices() {
    DispatchQueue.global().async {
      let enabled = CLLocationManager.locationServicesEnabled()
      DispatchQueue.main.async { self.servicesEnabled = enabled }
    }
  }

  // MARK: - 操作

  func start(_ config: RecorderConfig) throws {
    try requireAllowed()
    guard config.intervalValue > 0 else { throw recorderError("config", "記録間隔は正の値にする") }
    let store = try openStore()
    guard active == nil, try unfinished() == nil else {
      throw recorderError("busy", "未終了の記録がある")
    }
    let now = Date()
    let session = StoredSession(
      id: UUID().uuidString.lowercased(), state: "recording", startedUtcMs: utcMs(now),
      endedUtcMs: nil, utcOffsetMinutes: TimeZone.current.secondsFromGMT(for: now) / 60,
      originMs: monotonicMs(), lastAliveMs: 0, lastSeq: 0, config: config
    )
    try store.insert(session)
    active = session
    beginActivity()
    startUpdates(from: 0)
  }

  func pause() throws {
    guard var s = active, s.state == "recording" else { return }
    let now = elapsed(s)
    let pause = BreakRecord()
    pause.kind = "pause"
    pause.startMs = now
    s.state = "paused"
    s.lastAliveMs = now
    try openStore().update(s, opening: pause)
    manager.stopUpdatingLocation()
    latest = nil
    active = s
  }

  /// 一時停止と、中断のどちらからも再開する。
  func resume() throws {
    guard active?.state != "recording" else { return }
    try requireAllowed()
    let store = try openStore()
    guard var s = try active ?? unfinished() else { return }
    var lost: BreakRecord?
    if active == nil {
      s.originMs = recoveredOrigin(s)
      let now = elapsed(s)
      if s.state == "recording", now - s.lastAliveMs > Self.lostMs {
        let b = BreakRecord()
        b.kind = "processLost"
        b.startMs = s.lastAliveMs
        b.endMs = now
        lost = b
      }
    }
    let now = elapsed(s)
    s.state = "recording"
    s.lastAliveMs = now
    try store.update(s, closeAt: now, opening: lost)
    active = s
    beginActivity()
    startUpdates(from: now)
  }

  /// 中断中の記録は、最後に動作を確認できた時点で終了したものとして扱う。
  func finish() throws {
    let store = try openStore()
    guard var s = try active ?? unfinished() else { return }
    let now = active == nil ? s.lastAliveMs : elapsed(s)
    s.state = "finished"
    s.lastAliveMs = now
    s.endedUtcMs = s.startedUtcMs + now
    try store.update(s, closeAt: now)
    manager.stopUpdatingLocation()
    endActivity()
    active = nil
    latest = nil
    writeFailed = false
  }

  // MARK: - 参照

  func sessions() throws -> [SessionRecord] {
    try openStore().sessions().map { stored in
      let running = active?.id == stored.id ? active : nil
      let s = running ?? stored
      let r = SessionRecord()
      r.id = s.id
      r.state = running == nil && s.state != "finished" ? "interrupted" : s.state
      r.startedUtcMs = s.startedUtcMs
      r.endedUtcMs = s.endedUtcMs
      r.utcOffsetMinutes = s.utcOffsetMinutes
      r.elapsedMs = running.map(elapsed) ?? s.lastAliveMs
      r.lastSeq = s.lastSeq
      r.intervalMode = s.config.intervalMode
      r.intervalValue = s.config.intervalValue
      r.accuracyMode = s.config.accuracyMode
      if running != nil {
        r.writeFailed = writeFailed
        r.receivingFromMs = receivingFromMs
        r.latestFix = latest
      }
      return r
    }
  }

  // MARK: - 位置情報

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard var s = active, s.state == "recording" else { return }
    let now = elapsed(s)
    let wall = Date()
    var fixes: [FixRecord] = []
    for location in locations where location.horizontalAccuracy >= 0 {
      // 端末の時刻が変わっても経過時間が乱れないよう、測位からの古さだけを使う。
      let age = max(0, wall.timeIntervalSince(location.timestamp) * 1000)
      let at = (now - age).rounded()
      // 開始前や一時停止中に測位された古い値は使わない。
      guard at >= receivingFromMs else { continue }
      let f = FixRecord()
      f.seq = s.lastSeq + fixes.count + 1
      f.timeUtcMs = utcMs(location.timestamp)
      f.elapsedMs = at
      f.lat = location.coordinate.latitude
      f.lon = location.coordinate.longitude
      f.speedMps = location.speed >= 0 ? location.speed : nil
      f.speedAccuracyMps = location.speedAccuracy >= 0 ? location.speedAccuracy : nil
      // 平均海面からの高さ。垂直精度が 0 以下の時は、高度が無効。
      f.altitudeM = location.verticalAccuracy > 0 ? location.altitude : nil
      f.verticalAccuracyM = location.verticalAccuracy > 0 ? location.verticalAccuracy : nil
      f.horizontalAccuracyM = location.horizontalAccuracy
      fixes.append(f)
    }
    guard let last = fixes.last else { return }
    latest = last
    s.lastSeq = last.seq
    s.lastAliveMs = now
    guardWrite {
      try openStore().append(fixes, to: s)
      active = s
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    // 一時的な失敗は、受信が途絶した区間として後から分かる。権限の変化は別に通知される。
  }

  private func startUpdates(from elapsedMs: Double) {
    receivingFromMs = elapsedMs
    latest = nil
    switch active?.config.accuracyMode {
    case "low": manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    case "standard": manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    default: manager.desiredAccuracy = kCLLocationAccuracyBest
    }
    manager.startUpdatingLocation()
  }

  /// 記録中と一時停止中に、裏での動作を求め、動作していたことを定期的に記録する。
  private func beginActivity() {
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    if #available(iOS 17.0, *), backgroundActivity == nil {
      backgroundActivity = CLBackgroundActivitySession()
    }
    ticker?.invalidate()
    let timer = Timer(timeInterval: Self.tickSeconds, repeats: true) { [weak self] _ in
      self?.tick()
    }
    RunLoop.main.add(timer, forMode: .common)
    ticker = timer
  }

  private func endActivity() {
    ticker?.invalidate()
    ticker = nil
    if #available(iOS 17.0, *) {
      (backgroundActivity as? CLBackgroundActivitySession)?.invalidate()
    }
    backgroundActivity = nil
    manager.allowsBackgroundLocationUpdates = false
  }

  private func tick() {
    guard var s = active else { return }
    s.lastAliveMs = elapsed(s)
    guardWrite {
      try openStore().touch(s.id, aliveMs: s.lastAliveMs)
      active = s
    }
  }

  // MARK: - 補助

  private func requireAllowed() throws {
    guard servicesEnabled else { throw recorderError("disabled", "端末の位置情報がオフ") }
    guard isAllowed else { throw recorderError("permission", "位置情報の権限がない") }
  }

  private func unfinished() throws -> StoredSession? {
    try openStore().sessions().first { $0.state != "finished" }
  }

  private func elapsed(_ s: StoredSession) -> Double {
    max(s.lastAliveMs, (monotonicMs() - s.originMs).rounded())
  }

  /// 端末のスリープ中も進み、時刻の変更に影響されない時計。再起動で 0 に戻る。
  private func monotonicMs() -> Double {
    Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1_000_000
  }

  /// 再起動で単調時計が戻っていたら、端末の時刻から経過時間を求め直す。
  private func recoveredOrigin(_ s: StoredSession) -> Double {
    let now = monotonicMs()
    let byClock = now - s.originMs
    let byDate = utcMs(Date()) - s.startedUtcMs
    // 再起動後に長く経つと byClock だけでは見分けられないため、時刻とも比べる。
    if byClock >= s.lastAliveMs, abs(byClock - byDate) < 60_000 { return s.originMs }
    return now - max(s.lastAliveMs, byDate)
  }

  private func utcMs(_ date: Date) -> Double {
    (date.timeIntervalSince1970 * 1000).rounded()
  }

  /// 容量不足などで書けない場合も記録は続け、画面に警告を出せるようにする。
  private func guardWrite(_ body: () throws -> Void) {
    do {
      try body()
      writeFailed = false
    } catch {
      writeFailed = true
    }
  }
}
