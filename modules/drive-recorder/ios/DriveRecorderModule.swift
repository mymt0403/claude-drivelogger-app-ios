import CoreLocation
import ExpoModulesCore
import UIKit

struct RecorderConfig: Record {
  @Field var intervalMode: String = "time"
  @Field var intervalValue: Int = 1
  @Field var accuracyMode: String = "high"
}

/// 時刻と経過時間はミリ秒。JavaScript の数値に合わせて Double で渡す。
struct FixRecord: Record {
  @Field var seq: Int = 0
  @Field var timeUtcMs: Double = 0
  @Field var elapsedMs: Double = 0
  @Field var lat: Double = 0
  @Field var lon: Double = 0
  @Field var speedMps: Double?
  @Field var speedAccuracyMps: Double?
  @Field var altitudeM: Double?
  @Field var verticalAccuracyM: Double?
  @Field var horizontalAccuracyM: Double?
}

struct BreakRecord: Record {
  @Field var kind: String = ""
  @Field var startMs: Double = 0
  @Field var endMs: Double?
}

struct SessionRecord: Record {
  @Field var id: String = ""
  @Field var state: String = ""
  @Field var startedUtcMs: Double = 0
  @Field var endedUtcMs: Double?
  @Field var utcOffsetMinutes: Int = 0
  @Field var elapsedMs: Double = 0
  @Field var lastSeq: Int = 0
  @Field var intervalMode: String = ""
  @Field var intervalValue: Int = 0
  @Field var accuracyMode: String = ""
  @Field var writeFailed: Bool = false
  @Field var receivingFromMs: Double = 0
  @Field var latestFix: FixRecord?
}

struct StatusRecord: Record {
  @Field var permission: String = "notDetermined"
  @Field var precise: Bool = true
  @Field var servicesEnabled: Bool = true
}

/// JavaScript から呼ぶ窓口。状態を1つのスレッドだけで扱うため、すべてメインスレッドで実行する。
public final class DriveRecorderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DriveRecorder")

    /// 記録を置くフォルダ。iCloud のバックアップの対象から外してある。
    Function("dataDirectory") { () throws -> String in
      try RecorderStore.directory().path
    }

    AsyncFunction("status") { () -> StatusRecord in
      RecorderEngine.shared.status()
    }.runOnQueue(.main)

    AsyncFunction("requestPermission") { (promise: Promise) in
      RecorderEngine.shared.requestPermission { promise.resolve($0) }
    }.runOnQueue(.main)

    AsyncFunction("start") { (config: RecorderConfig) throws in
      try RecorderEngine.shared.start(config)
    }.runOnQueue(.main)

    AsyncFunction("pause") { () throws in
      try RecorderEngine.shared.pause()
    }.runOnQueue(.main)

    AsyncFunction("resume") { () throws in
      try RecorderEngine.shared.resume()
    }.runOnQueue(.main)

    AsyncFunction("finish") { () throws in
      try RecorderEngine.shared.finish()
    }.runOnQueue(.main)

    AsyncFunction("listSessions") { () throws -> [SessionRecord] in
      try RecorderEngine.shared.sessions()
    }.runOnQueue(.main)

    AsyncFunction("fetchFixes") { (id: String, afterSeq: Int, limit: Int) throws -> [FixRecord] in
      try RecorderEngine.shared.openStore().fixes(id, after: afterSeq, limit: limit)
    }.runOnQueue(.main)

    AsyncFunction("fetchBreaks") { (id: String) throws -> [BreakRecord] in
      try RecorderEngine.shared.openStore().breaks(id)
    }.runOnQueue(.main)

    AsyncFunction("acknowledge") { (id: String, upToSeq: Int) throws in
      try RecorderEngine.shared.openStore().acknowledge(id, upTo: upToSeq)
    }.runOnQueue(.main)

    AsyncFunction("closeSession") { (id: String) throws in
      try RecorderEngine.shared.openStore().deleteFinished(id)
    }.runOnQueue(.main)

    /// expo-sharing は1ファイルずつしか渡せないため、CSV の2つなどをまとめて渡す窓口を持つ。
    AsyncFunction("shareFiles") { (paths: [String], promise: Promise) in
      guard let screen = self.appContext?.utilities?.currentViewController() else {
        throw recorderError("screen", "共有画面を開けない")
      }
      let share = UIActivityViewController(
        activityItems: paths.map { URL(fileURLWithPath: $0) }, applicationActivities: nil
      )
      // iPad で動かした場合は、出す位置を決めないと落ちる。
      share.popoverPresentationController?.sourceView = screen.view
      share.popoverPresentationController?.sourceRect = CGRect(
        x: screen.view.bounds.midX, y: screen.view.bounds.midY, width: 0, height: 0
      )
      share.completionWithItemsHandler = { _, _, _, _ in promise.resolve(nil) }
      screen.present(share, animated: true)
    }.runOnQueue(.main)
  }
}
