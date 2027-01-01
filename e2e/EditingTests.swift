import XCTest

/// 架空の記録（tests/fixtures/reference.dlbackup）を入れた状態で、詳細画面を操作する。
@MainActor
final class EditingTests: AppTestCase {
  func test1GraphAndZoom() {
    openDetail()
    tap("グラフへ移動")
    needText("距離のグラフ")
    pause(1)
    shot("graph-distance")
    tap("速度")
    needText("速度のグラフ")
    shot("graph-speed")
    tap("速度による色分け")
    let route = need(element(startingWith: "走行ルートの図"), "走行ルートの図")
    route.pinch(withScale: 1.5, velocity: 1)
    pause(1)
    print("拡大率: \(String(describing: route.value))")
    shot("zoom-small")
    route.pinch(withScale: 2, velocity: 1)
    print("拡大率: \(String(describing: route.value))")
    // この記録は図の中央に線がないため、1本の指で右側の線を引き寄せる。
    route.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.5)).press(
      forDuration: 0.05,
      thenDragTo: route.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.5)))
    pause(1)
    print("拡大率: \(String(describing: route.value))")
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

  /// 名前の順で最後に動かす。これより後は、地図がオンのまま残る。
  func test5AppleMap() {
    openDetail()
    tap("地図を表示")
    tapAlert("地図を表示する")
    XCTAssertTrue(button("地図を表示").waitForNonExistence(timeout: 10), "地図に切り替わらない")
    // 地図の画像は、通信で読み込まれる。
    pause(8)
    shot("map-detail")
    tap("速度による色分け")
    pause(2)
    shot("map-speed")
    tap("不要な区間を削除")
    pause(5)
    shot("map-exclude")
  }

  private func openDetail() {
    open()
    need(app.buttons.matching(
      NSPredicate(format: "label == '一覧' OR label BEGINSWITH '一覧, '")
    ).firstMatch, "一覧").tap()
    need(app.buttons.matching(
      NSPredicate(format: "label CONTAINS '木更津市'")
    ).firstMatch, "一覧の記録").tap()
    needText("走行距離")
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
