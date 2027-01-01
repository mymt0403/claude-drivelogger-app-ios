import ExpoModulesCore
import UIKit

public final class SegmentedControlModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SegmentedControl")

    View(SegmentedControlView.self) {
      Events("onChoose")

      Prop("labels") { (view: SegmentedControlView, labels: [String]) in
        view.setLabels(labels)
      }

      Prop("selectedIndex") { (view: SegmentedControlView, index: Int) in
        view.setSelectedIndex(index)
      }
    }
  }
}

/// UISegmentedControl を、そのまま画面に置く。見た目と読み上げは iOS に任せる。
public final class SegmentedControlView: ExpoView {
  let onChoose = EventDispatcher()
  private let control = UISegmentedControl()
  private var selectedIndex = 0

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    control.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    control.addTarget(self, action: #selector(choose), for: .valueChanged)
    addSubview(control)
  }

  override public func layoutSubviews() {
    super.layoutSubviews()
    control.frame = bounds
  }

  func setLabels(_ labels: [String]) {
    control.removeAllSegments()
    for (index, label) in labels.enumerated() {
      control.insertSegment(withTitle: label, at: index, animated: false)
    }
    showSelection()
  }

  func setSelectedIndex(_ index: Int) {
    selectedIndex = index
    showSelection()
  }

  /// 名前と選択の届く順は決まっていないため、どちらが後でも合わせる。
  private func showSelection() {
    if selectedIndex < control.numberOfSegments, control.selectedSegmentIndex != selectedIndex {
      control.selectedSegmentIndex = selectedIndex
    }
  }

  @objc private func choose() {
    selectedIndex = control.selectedSegmentIndex
    onChoose(["index": selectedIndex])
  }
}
