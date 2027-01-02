import XCTest

/// 架空の記録（tests/fixtures/reference.dlbackup）を入れた状態で、詳細画面を操作する。
@MainActor
final class EditingTests: AppTestCase {
  func test1GraphAndZoom() {
    openDetail()
    tap("高度の値について")
    needText("高度は補正していない")
    shot("altitude-note")
    tap("グラフへ移動")
    needText("距離のグラフ")
    pause(1)
    shot("graph-distance")
    tap("速度")
    needText("速度のグラフ")
    shot("graph-speed")
    tap("高度")
    needText("高度のグラフ")
    tap("速度による色分け")
    let route = need(element(startingWith: "走行ルートの図"), "走行ルートの図")
    route.pinch(withScale: 1.5, velocity: 1)
    // 指の動きは指定した倍率のとおりにならないため、実際の拡大率から動かす量を決める。
    let value = route.value as? String ?? ""
    print("拡大率: \(value)")
    guard let scale = Double(value.dropLast()), scale > 1 else { return stop("拡大できない（\(value)）") }
    // 中央から右へ約90ポイントの所にある縦の線を、1本の指で中央まで引き寄せる。
    var rest = 90 * CGFloat(scale)
    while rest > 1 {
      let step = min(rest, route.frame.width * 0.6)
      let from = route.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.5))
      from.press(
        forDuration: 0.05, thenDragTo: from.withOffset(CGVector(dx: -step, dy: 0)),
        withVelocity: .slow, thenHoldForDuration: 0.1)
      rest -= step
    }
    pause(1)
    shot("zoom")
  }

  func test2ExcludeAndUndo() {
    openDetail()
    let distance = metric("走行距離")
    tap("不要な区間を削除")
    let end = metric("終点 ")
    dragEndThumb()
    pause(1)
    XCTAssertNotEqual(metric("終点 "), end, "つまみで動かない")
    let start = metric("始点 ")
    tap("始点を後へ")
    XCTAssertNotEqual(metric("始点 "), start, "矢印で動かない")
    shot("exclude")
    tap("この区間を削除")
    tapAlert("削除する")
    needText("区間を削除しました")
    XCTAssertNotEqual(metric("走行距離"), distance)
    shot("excluded")
    tap("直前の編集を取り消す")
    tapAlert("はい")
    needText("区間の削除を取り消しました")
    XCTAssertEqual(metric("走行距離"), distance)
  }

  func test3SplitAndJoin() {
    open()
    tab("一覧").tap()
    tap("選択")
    tap("すべて選択")
    needText("選択をやめる")
    shot("select")
    openDetail()
    let distance = metric("走行距離")
    tap("記録を分割")
    needText("分割 ")
    shot("split")
    tap("この地点で分割する")
    tapAlert("分割する")
    needText("分割しました")
    XCTAssertNotEqual(metric("走行距離"), distance)
    tap("分割を元に戻す")
    tapAlert("はい")
    needText("分割を元に戻しました")
    XCTAssertEqual(metric("走行距離"), distance)
  }

  func test4Share() {
    openDetail()
    tap("記録を書き出す（CSV・GPX）")
    let csv = need(element(startingWith: "CSV（"), "CSV")
    pause(1)
    shot("export-format")
    csv.tap()
    let sheet = app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier IN %@", ["ActivityListView", "UIActivityContentView"])
    ).firstMatch
    need(sheet, "共有画面", within: 30)
    pause(2)
    shot("share")
  }

  /// 線だけの図のテストより後に動かす。これより後は、地図がオンのまま残る。
  func test5AppleMap() {
    openDetail()
    tap("地図を表示")
    tapAlert("地図を表示する")
    // 10秒で切り替わらなかったことがある。かかった時間を残し、遅いだけなのかを見分ける。
    let start = Date()
    if !button("地図を表示").waitForNonExistence(timeout: 30) { stop("地図に切り替わらない") }
    print(String(format: "地図への切り替え: %.1f秒", Date().timeIntervalSince(start)))
    // 地図の画像は、通信で読み込まれる。
    pause(8)
    shot("map-detail")
    tap("速度による色分け")
    pause(2)
    shot("map-speed")

    // 現在地は、始点の近くに固定してある。
    tap("現在地の表示")
    tapAlert("同意して続ける")
    pause(5)
    shot("map-current")
    let map = app.coordinate(withNormalizedOffset: CGVector(dx: 0.6, dy: 0.35))
    map.press(forDuration: 0.05, thenDragTo: map.withOffset(CGVector(dx: -120, dy: 0)))
    need(button("現在地を追う"), "現在地を追う").tap()
    XCTAssertTrue(button("現在地を追う").waitForNonExistence(timeout: 10), "追いかけ始めない")
    tap("現在地の表示")
    pause(3)
    shot("map-current-off")
    tap("不要な区間を削除")
    pause(5)
    shot("map-exclude")
  }

  /// 地図がオンのまま残っていることを前提とする。
  func test6Playback() {
    openDetail()
    let distance = number("走行距離")
    pause(5)
    tap("走行を再生")
    tapAlert("再生する")
    need(button("再生を一時停止"), "再生を一時停止")
    shot("play-start")
    pause(1)
    shot("play-running")
    tap("再生を一時停止")
    pause(4)
    shot("play-paused")
    tap("車の種類")
    need(element(startingWith: "バイク"), "バイク").tap()
    tap("再生の速さ")
    need(element(startingWith: "120倍"), "120倍").tap()
    tap("再生を続ける")
    pause(4)
    shot("play-moving")
    need(button("最初から再生"), "最初から再生", within: 60)
    XCTAssertEqual(number("再生中の値 走行距離"), distance, "終点で詳細の値と一致しない")
    shot("play-finish")
    // 120倍のままでは、15分の地点から3秒ほどで終点に着き、止める操作が間に合わない。
    tap("再生の速さ")
    need(element(startingWith: "10倍"), "10倍").tap()

    // 15分の吹き出しを押すと、その時点から始まる。
    // 地図の印は部品として見つからないため、iPhone 17 の画像で確かめた位置を押す。
    // 反応しないことがあったため、3回とも始まることを確かめる。
    for turn in 1...3 {
      tap("再生を閉じる")
      XCTAssertTrue(button("再生を閉じる").waitForNonExistence(timeout: 10), "再生が閉じない")
      pause(3)
      if turn == 1 { shot("play-closed") }
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.678, dy: 0.399)).tap()
      need(button("再生を一時停止"), "\(turn)回目の再生を一時停止").tap()
      // 15分の地点は13.3 km。始点から始まった場合は、ここまでに届かない。
      XCTAssertGreaterThanOrEqual(number("再生中の値 走行距離"), 13, "15分の地点から始まらない")
    }
    pause(3)
    shot("play-bubble")
  }

  func test7DarkAndLandscape() {
    defer {
      XCUIDevice.shared.orientation = .portrait
      XCUIDevice.shared.appearance = .light
    }
    XCUIDevice.shared.appearance = .dark
    openDetail()
    pause(8)
    shot("map-dark")
    XCUIDevice.shared.orientation = .landscapeLeft
    pause(5)
    shot("map-landscape")
    tap("走行を再生")
    tap("再生を一時停止")
    pause(3)
    shot("play-landscape")
    tap("不要な区間を削除")
    needText("紫色の部分を削除します")
    pause(3)
    shot("exclude-landscape")
  }

  /// 設定の切り替えが効き、一番下の項目が下のタブに隠れないこと。
  func test8Settings() {
    open()
    tab("設定").tap()
    need(interval("時間", "1 秒"), "記録間隔（時間） 1 秒")
    interval("距離", "使わない").tap()
    tap("10 m")
    tapAlert("変更する")
    need(interval("距離", "10 m"), "記録間隔（距離） 10 m")
    need(interval("時間", "使わない"), "記録間隔（時間） 使わない")
    pause(1)
    shot("settings-distance")
    interval("時間", "使わない").tap()
    tap("1 秒")
    tapAlert("変更する")
    need(interval("時間", "1 秒"), "記録間隔（時間） 1 秒")

    for _ in 0..<4 { app.swipeUp() }
    pause(1)
    shot("settings-bottom")
    let last = need(button("出典"), "出典")
    XCTAssertLessThanOrEqual(last.frame.maxY, tab("設定").frame.minY, "最後の項目がタブに隠れている")
    last.tap()
    needText("ボタンなどの印")
  }

  private func interval(_ kind: String, _ value: String) -> XCUIElement {
    app.buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "記録間隔（\(kind)）", value)
    ).firstMatch
  }

  /// つまみは読み上げの対象から外してあるため、説明文の位置から場所を求める。
  private func dragEndThumb() {
    let note = need(element(startingWith: "紫色の部分を削除します"), "説明")
    // 余白16、つまみの半径14、欄の間隔8、欄の高さ44。終点は全体の1割の所から始まる。
    let length = app.frame.width - 60
    let y = note.frame.maxY + 8 + 22
    let origin = app.coordinate(withNormalizedOffset: .zero)
    let from = origin.withOffset(CGVector(dx: 30 + length * 0.1, dy: y))
    let to = origin.withOffset(CGVector(dx: 30 + length * 0.4, dy: y))
    from.press(forDuration: 0.1, thenDragTo: to)
  }
}

/// 再生中の線を確かめるための動き。録画はワークフローが行い、線の太さや乱れは動画で見る。
/// 地図がオンで、再生の同意を済ませた状態（EditingTests の後）を前提とする。
@MainActor
final class PlaybackLineTests: AppTestCase {
  func test1Line() {
    openDetail()
    pause(3)
    tap("走行を再生")
    need(button("再生を一時停止"), "再生を一時停止")
    for speed in ["10倍", "30倍"] {
      tap("再生の速さ")
      need(element(startingWith: speed), speed).tap()
      pause(12)
    }
    XCTAssertGreaterThan(number("再生中の値 走行距離"), 1, "再生が進まない")
  }
}
