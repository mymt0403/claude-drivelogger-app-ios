# 設計（iOS 版、2027-01-01 承認）

## 1. 構成

```text
画面（React Native） → 集計・編集・書き出し（TypeScript） → app.db（expo-sqlite）
                              ↑ 取り込み・受領確認
Swift モジュール：CLLocationManager → recorder.db
```

- Swift は、受信した点を間引かずに `recorder.db` へ書く。
- TypeScript は未取り込みの点を読み、`SaveFilter` と途絶の判定を通して `app.db` に保存し、その後に受領を返す。Swift は受領された点を消す。
- 取り込みの途中でアプリが落ちても、記録IDと連番で重複を除いてやり直せる。

## 2. フォルダ

```text
app/                    画面（expo-router）
src/domain/             集計、編集、CSV・GPX、再生（React に依存しない）
src/data/               DB、取り込み、地名、バックアップ
src/features/           recording / history / detail / route / settings
modules/drive-recorder/ Swift の記録モジュール
assets/geo/             市区町村の境界（Android 版と同じファイル）
tests/
tool/dev.ps1            開発コマンドの入口（PATH は変えない）
```

## 3. Swift モジュールの窓口

`start` `pause` `resume` `finish` `listSessions` `fetchFixes` `fetchBreaks` `acknowledge` `closeSession` `requestPermission` `status` `dataDirectory`。現在地は地図の部品が示すため、窓口は設けない（DECISIONS D-16）。Android 版の `pigeons/recorder_api.dart` に合わせる。

- 権限は「使用中のみ」。裏での記録は `allowsBackgroundLocationUpdates` と、iOS 17 以上では `CLBackgroundActivitySession` で続ける。
- 自動の一時停止（`pausesLocationUpdatesAutomatically`）は切る。
- 「正確な位置情報」がオフの場合は、記録画面で警告する。
- DBのファイルは iCloud バックアップの対象から外し、画面ロック中も書ける保護の設定にする。

## 4. データと計算

- 表の構成、集計の値、CSV・GPX の形式は Android 版と同じ。`altitude_datum` だけ海抜を示す値にする。
- 同じ架空の記録を Dart 版と TypeScript 版に通し、距離・時間・CSV が一致することをテストで確かめる。

## 5. エラー処理

| 事象 | 動作 |
|---|---|
| 権限なし、位置情報オフ | 始めずに設定へ案内する。記録中なら警告を出し、記録は残す |
| 書き込みの失敗、容量不足 | 警告し、保存済みの分を残す |
| アプリの終了、再起動 | 次に開いた時に「中断」とし、再開か終了を選ぶ。空白は線で結ばない |
| 地図を読み込めない | 記録と数値の表示は続ける |

**制約：** 利用者がアプリを上へ払って終了すると記録は止まる。iOS では避けられないため、アプリの中で説明する。

## 6. テスト

- Windows：TypeScript の静的解析、単体・画面テスト、Android 版との計算の比較。
- クラウド：Swift のコンパイル。
- iPhone：画面消灯、他アプリの利用、終了と再起動、長時間、電池、実走。**実機がないと、裏での記録は確認できない。**
