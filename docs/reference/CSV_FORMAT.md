# CSVの仕様（format_version 3）

`recordings.csv`（記録）と `points.csv`（GPSポイント）の2ファイル。`recording_id` で対応付ける。記録を GPX（`GPX_FORMAT.md`）にしてから変換して作る。

- 「端末に保存」では、ファイル名の先頭に `drivelogger_日付_時刻_` を付ける。内容は同じ。
- 文字コード：UTF-8（BOM付き）。改行：CRLF。区切り：カンマ。
- カンマ、引用符、改行を含む値だけを `"` で囲む。値の中の `"` は `""` とする。
- 欠損値は空欄。日時は ISO 8601 の UTC（例：`2026-05-01T08:12:00.000Z`）。
- 列の追加・変更時は `format_version` を上げる。

## recordings.csv

| 列 | 単位・内容 |
|---|---|
| format_version | 形式の版 |
| recording_id | 記録ID（UUID） |
| started_at / ended_at | 開始・終了日時。始点・終点を含む区間を削除した記録などでは、編集後の日時 |
| utc_offset_minutes | 記録開始時の端末の時差（分。日本は540） |
| active_time_s | 走行時間（秒）。一時停止、削除区間、開始地点より前を除き、停車時間は含む |
| distance_m | 走行距離（m） |
| average_speed_mps / moving_average_speed_mps | 平均速度・移動平均速度（m/s） |
| origin / destination | 出発地・到着地点の市区町村名。求められない場合は「緯度, 経度」 |
| interval_mode / interval_value | `time`（秒）または `distance`（m）と、その値 |
| accuracy_mode | `low`・`standard`・`high` |
| altitude_datum | 高度の基準。`ellipsoid`（楕円体高）または `msl`（平均海面） |
| original_started_at | `started_at` と同じ（版2との互換のために残した列） |
| detected_at | 車での移動を検知した日時。手動で始めた記録は空欄 |
| operated_at | 通知から記録開始を操作した日時。手動で始めた記録は空欄 |

## points.csv

| 列 | 単位・内容 |
|---|---|
| format_version / recording_id | 同上 |
| point_id | 記録内の連番。編集で除いた点の番号は飛ぶ |
| time | 取得日時 |
| elapsed_s | `started_at` からの経過秒。端末の時刻変更の影響を受けない |
| latitude / longitude | 緯度・経度（度、WGS84） |
| speed_mps / speed_accuracy_mps | 端末が測定した速度と精度（m/s） |
| altitude_m / vertical_accuracy_m | 高度と精度（m）。補正なし |
| horizontal_accuracy_m | 水平精度（m） |
| provider | 取得元 |
| recording_state | `recording`、`paused`、`buffer`（記録開始の操作より前に取得した点） |
| edit_state | 常に `active`（版2との互換のために残した列） |
| quality | `valid`、`low_accuracy`、`jump`。一時停止中の点は空欄 |

## 変更履歴

- 3：編集後の内容だけを出す。削除した区間と、変更後の開始地点より前の点、変更前の開始日時を含めない。`elapsed_s` の起点を `started_at` に変更。列の並びは版2と同じ。
- 2：`recordings.csv` の末尾に3列を追加。`recording_state` に `buffer`、`edit_state` に `before_start` を追加。
- 1：初版。
