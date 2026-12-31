# 市区町村の境界データ

`municipalities.bin` は「国土数値情報（行政区域データ）」（国土交通省、2025年1月1日時点、CC BY 4.0）を加工して作成した。

- 配布元：https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html
- 加工内容：境界線を許容誤差20mで簡略化し、`tool/build_municipalities.dart` で独自形式に変換した。
- アプリの画面にも、出典と加工した旨を表示する必要がある。
