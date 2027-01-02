import XCTest

/// アプリを外側から操作する部品。表示される文言で探すため、文言を変えたらここも直す。
@MainActor
class AppTestCase: XCTestCase {
  var app: XCUIApplication { XCUIApplication(bundleIdentifier: "dev.drivelogger.ios") }

  func open() {
    continueAfterFailure = false
    app.launch()
  }

  func pause(_ seconds: TimeInterval) {
    _ = XCTWaiter.wait(for: [XCTestExpectation(description: "待つ")], timeout: seconds)
  }

  // MARK: - 探す

  func button(_ label: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
  }

  func element(startingWith text: String) -> XCUIElement {
    app.descendants(matching: .any)
      .matching(NSPredicate(format: "label BEGINSWITH %@", text)).firstMatch
  }

  @discardableResult
  func need(_ element: XCUIElement, _ name: String, within seconds: TimeInterval = 15) -> XCUIElement {
    if !element.waitForExistence(timeout: seconds) { stop("「\(name)」が表示されない") }
    return element
  }

  func needText(_ text: String, within seconds: TimeInterval = 15) {
    need(element(startingWith: text), text, within: seconds)
  }

  /// 「走行距離 0.15 km」のような欄の、見出しを除いた値。
  func metric(_ name: String) -> String {
    let label = need(element(startingWith: name), name).label
    return String(label.dropFirst(name.count))
  }

  /// 欄の最初の数。「00:01:40」は秒に直す。まだ値がなければ 0。
  func number(_ name: String) -> Double {
    let text = metric(name)
    guard let range = text.range(of: "[0-9][0-9:.]*", options: .regularExpression) else { return 0 }
    return text[range].split(separator: ":").reduce(0) { $0 * 60 + (Double($1) ?? 0) }
  }

  func wait(_ name: String, toReach goal: Double, within seconds: TimeInterval) {
    let limit = Date().addingTimeInterval(seconds)
    while number(name) < goal {
      if Date() > limit { stop("「\(name)」が \(goal) に届かない（\(metric(name))）") }
      pause(1)
    }
  }

  // MARK: - 操作する

  /// 画面の下に隠れている場合は、下の欄を送ってから押す。
  func tap(_ label: String) {
    let target = need(button(label), label)
    for _ in 0..<8 where !target.isHittable {
      // 横向きでは、右半分が下の欄になる。
      let bottom = app.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.85))
      let middle = app.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.65))
      bottom.press(forDuration: 0.05, thenDragTo: middle)
    }
    target.tap()
  }

  func tapAlert(_ label: String) {
    need(app.alerts.buttons[label].firstMatch, label).tap()
  }

  /// 下のタブ。読み上げの名前に、位置などが続くことがある。
  func tab(_ name: String) -> XCUIElement {
    need(app.buttons.matching(
      NSPredicate(format: "label == %@ OR label BEGINSWITH %@", name, name + ", ")
    ).firstMatch, name)
  }

  func openDetail() {
    open()
    tab("一覧").tap()
    need(app.buttons.matching(
      NSPredicate(format: "label CONTAINS '木更津市'")
    ).firstMatch, "一覧の記録").tap()
    needText("走行距離")
  }

  /// 画面を画像に残す。シミュレーターでは、Mac のフォルダへ直接書ける。
  func shot(_ name: String) {
    guard let folder = ProcessInfo.processInfo.environment["OUT"] else { return }
    let file = URL(fileURLWithPath: folder).appendingPathComponent("e2e-\(name).png")
    do {
      try XCUIScreen.main.screenshot().pngRepresentation.write(to: file)
    } catch {
      print("画像を書けない: \(error)")
    }
  }

  /// その時の画面と、見えている部品の一覧を残して、テストを止める。
  func stop(_ message: String) {
    shot("failed-\(type(of: self))")
    print(app.debugDescription)
    XCTFail(message)
  }
}
