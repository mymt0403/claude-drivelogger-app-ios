import XCTest

/// 記録がない状態から、架空の位置を動かしながら記録する。名前の順に実行される。
@MainActor
final class RecordingTests: AppTestCase {
  /// 他のアプリを使っている間も、途切れずに記録が続くこと。
  func test1RecordsInBackground() {
    open()
    tap("地図を表示")
    tapAlert("地図を表示する")
    tap("記録を開始")
    tapAlert("同意して続ける")
    allowLocation()
    need(button("一時停止"), "一時停止")
    needText("GPSを受信しています", within: 30)
    wait("走行距離", toReach: 0.1, within: 60)
    pause(5)
    shot("recording")
    tap("地図を拡大")
    needText("現在速度（平均）")
    pause(2)
    shot("recording-expanded")
    XCTAssertFalse(button("一覧").isHittable, "地図を広げてもタブが残っている")
    tap("地図を元の大きさに戻す")
    needText("水平精度")
    need(button("一覧"), "一覧")

    // 地図を指で動かすと追いかけるのをやめ、ボタンで戻る。
    let map = app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.3))
    map.press(forDuration: 0.05, thenDragTo: map.withOffset(CGVector(dx: -200, dy: 0)))
    need(button("現在地を追う"), "現在地を追う")
    pause(2)
    shot("recording-moved")
    tap("現在地を追う")
    XCTAssertTrue(button("現在地を追う").waitForNonExistence(timeout: 10), "追いかけ始めない")
    pause(2)
    shot("recording-follow")

    let before = number("走行時間")
    let lag = unsavedSeconds()
    XCUIDevice.shared.press(.home)
    pause(40)
    app.activate()
    wait("走行時間", toReach: before + 38, within: 15)
    XCTAssertLessThanOrEqual(unsavedSeconds() - lag, 5, "裏にいる間に途切れた")

    finish()
    shot("finished")
  }

  /// 一時停止中は時間が進まず、強制終了の後は中断として再開できること。
  func test2PausesAndRecovers() {
    open()
    tap("記録を開始")
    need(button("一時停止"), "一時停止")
    wait("走行距離", toReach: 0.05, within: 60)

    tap("一時停止")
    needText("一時停止中")
    pause(3)
    let paused = number("走行時間")
    pause(5)
    XCTAssertEqual(number("走行時間"), paused, "一時停止中に時間が進んだ")
    shot("paused")
    tap("再開")
    wait("走行時間", toReach: paused + 5, within: 30)
    let lag = unsavedSeconds()

    app.terminate()
    // 10秒を超えて止まると、アプリが終了していた区間として残る。
    pause(12)
    app.launch()
    needText("記録が中断しています")
    pause(5)
    shot("interrupted")
    tap("再開")
    needText("GPSを受信しています", within: 30)
    XCTAssertGreaterThan(unsavedSeconds() - lag, 10, "中断した区間が残っていない")

    finish()
  }

  /// 1秒ごとに記録するため、走行時間と点の数の差が、点のない秒数になる。
  private func unsavedSeconds() -> Double {
    number("走行時間") - number("保存した点")
  }

  private func allowLocation() {
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    let allow = springboard.buttons.matching(
      NSPredicate(format: "label IN %@", ["Allow While Using App", "アプリの使用中は許可"])
    ).firstMatch
    need(allow, "位置情報の許可").tap()
  }

  private func finish() {
    tap("終了")
    tapAlert("終了する")
    needText("未記録")
  }
}
