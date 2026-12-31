# ドライブ記録（iOS 版）

車の走行経路を端末内に記録する iPhone アプリ。React Native + Expo で作る。
Android 版（Flutter）は `C:\work\cluade-drivelogger-app` にある。

**現在の状態：手順0～2が完了。手順3はコードまで作成し、Swift のコンパイルと iPhone での確認は未実施。手順4のうち、一覧・詳細・設定の画面を先に作った。**

確認は `.\tool\dev.ps1 npm run check`（型検査、lint、テスト）。

- [要件](docs/REQUIREMENTS.md)
- [技術選定と設計判断](docs/DECISIONS.md)
- [設計](docs/DESIGN.md)
- [実装計画](docs/IMPLEMENTATION_PLAN.md)
- [開発ログ](docs/DEVELOPMENT_LOG.md)
- `docs/reference/`：Android 版から複製した要件定義書と、CSV・GPX の仕様（2027-01-01 時点）
