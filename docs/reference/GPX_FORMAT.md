# GPXの仕様（gpx_format_version 1）

[GPX 1.1](https://www.topografix.com/GPX/1/1/) に沿ったファイル。1件の記録を1ファイルにする。

- ファイル名：`drivelogger_開始日付_開始時刻.gpx`（端末の時刻）。同じ時刻の記録が複数あれば、末尾に `_2` などを付ける。
- 文字コード：UTF-8（BOMなし）。改行：LF。
- 編集後の内容だけを出す。削除した区間と、変更後の開始地点より前の点は含めない。
- CSVは、この GPX を変換して作る。列の内容は `CSV_FORMAT.md` のとおり。

## 標準の項目

| 項目 | 内容 |
|---|---|
| metadata/time | 記録の開始日時（UTC） |
| trk/name | 「出発地 → 到着地点」 |
| trkseg | 途切れのないルート。一時停止、GPSの途絶、削除した区間などで分ける |
| trkpt の lat / lon | 緯度・経度（度、WGS84） |
| trkpt/ele | 高度（m）。補正なし。Android では楕円体高のため、海抜より数十m高い場合がある。測定値がなければ省く |
| trkpt/time | 取得日時（UTC） |

## 拡張項目（名前空間 `urn:drivelogger:gpx:1`、接頭辞 `dl`）

属性の名前と単位は、CSVの列と同じ。値がない項目は省く。対応していないアプリでは無視される。

| 要素 | 場所 | 内容 |
|---|---|---|
| dl:recording | trk/extensions | `recordings.csv` の各列と、`gpx_format_version` |
| dl:unusedPoint | trk/extensions | ルートに使わない点（精度が低い、位置が飛んだ、一時停止中）。ほかのアプリで線が乱れないよう、trkseg には入れない |
| dl:point | trkpt/extensions | 連番、経過秒、速度、精度など、標準の項目にない値 |

拡張項目を追加・変更した時は `gpx_format_version` を上げる。
