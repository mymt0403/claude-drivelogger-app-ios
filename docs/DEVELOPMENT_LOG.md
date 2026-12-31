# 開発ログ（iOS 版）

## 2027-01-01：調査と計画

- フォルダを作り、Android 版から `CLAUDE.md`、要件定義書、CSV・GPX の仕様を複製した。
- 開発環境を調べた。Node.js は、コマンドとしても標準の置き場所にも見つからない。
- Expo、npm、Apple の公式情報と、expo-location のソースを確認した。
- 要件の違い、技術選定、設計、実装計画を作成した。**承認待ち。**
- 実施していないこと：コードの作成、ソフトの導入、Git の初期化、テスト。
- Android 版のファイルは変更していない。

## 2027-01-01：手順0～2と、手順3のコード

- 計画の承認を受け、Node.js 24.24.0（公式のハッシュ値と一致）を `E:\tools` に置き、Expo SDK 58 の部品を入れ、Git を初期化した。コミットはしていない。
- 手順1：Android 版の計算を TypeScript へ移植した。`tool/make_reference_test.dart` で Android 版のコードから正解を作り、集計・色分け・グラフ・再生が一致し、CSV・GPX が1文字も違わないことを確かめた。
- 手順2：DB、分割と結合、取り込み、書き出し、復元を作った。Android 版のコードで作ったバックアップ（版5）を復元できた。版2～4は、列を除いて再現したファイルで確かめた。
- 手順3：Swift の記録モジュール（`modules/drive-recorder/`）と、地図のない最小の記録画面を作った。
- 確認結果：テスト74件（7ファイル）、型検査、lint が合格。`expo install --check` は問題なし。iOS 用の JavaScript のまとめに成功し、自動リンクが Swift モジュールを認識した。
- **未確認：Swift のコンパイル、expo-sqlite と expo-file-system を使う実際の動作、iPhone での記録。** テストでは Node.js の SQLite と、記録モジュールの代わりを使っている。iOS 版のバックアップを Android 版で復元することも試していない。
- 問題と対応：react-dom の版がずれて導入に失敗したため、版を固定した。正解データの作成が5分で終わらず止め、作り直したところ37秒で終わった。止まった原因は特定していない。
- Android 版のフォルダは、正解データの作成の前後で `git status` に変化がない。
- 残した一時ファイル：`E:\tools\node-dl-24.24.0`、`E:\tools\drivelogger-tmp\ios-export-*`。
- 次：Apple Developer Program、Expo のアカウント、iPhone の用意と、Expo へのコード送信の承認を待つ。
