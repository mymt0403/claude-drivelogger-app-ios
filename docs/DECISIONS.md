# 技術選定・設計判断（iOS 版）

調査日：2027-01-01。**同日に、推奨案どおり承認済み**（見出しの「提案」は起案時の表記）。SNS画像だけは、利用者の決定で今回見送る。コードを Expo へ送る前には、改めて承認を得る。

## D-01 土台：Expo SDK 58（React Native 0.88、TypeScript）

- React Native + Expo は利用者の指定。版は公式の対応表で最新のもの。iOS 16.4 以上、Xcode 26.4 以上、Node.js 22.13 以上が条件。
- npm の `react-native` の最新は 0.89.1 だが、SDK 58 が対応する 0.88 を使う。

## D-02 ビルド：Expo のクラウドビルド（EAS Build）（提案）

iOS アプリは Mac の Xcode でしかビルドできない。手元は Windows で、用意済みの Mac（macOS 12.7.6）で使える Xcode は 14.2 までなので足りない。

| 案 | 長所 | 短所 |
|---|---|---|
| **A. EAS Build（推奨）** | Mac なしで、実機用のビルドと App Store への提出ができる | **ソースコードを Expo のサーバーへ送る。** Expo のアカウントと、有料の Apple Developer Program が必要。無料枠は Android・iOS 合わせて15回（回数が戻る時期は記載なし）で、待ち時間が長い |
| B. 新しい Mac を買う | コードを外へ出さない。回数の制限がない | 費用が大きい |

無料枠の節約のため、開発用のアプリ（development build）を一度 iPhone に入れ、画面と計算の変更は再ビルドせずに試す。Swift を変えた時だけビルドする。

## D-03 GPS の記録：小さい Swift モジュールを自作（提案）

| 案 | 長所 | 短所 |
|---|---|---|
| **A. Swift で自作（推奨）** | 全項目を扱え、受信した点を JavaScript を通さずに保存できる | Windows ではコンパイルを確かめられず、クラウドビルドで初めて分かる |
| B. expo-location 58.0.24（MIT） | Swift を書かずに済む | 下の3点が足りない |
| C. react-native-background-geolocation 5.10.1 | 高機能 | 商用のライセンス費用を要確認 |

expo-location を推奨しない理由（SDK 58 のソースで確認）：

1. **裏での記録を保つ `CLBackgroundActivitySession` を使っていない。** Apple の資料は、裏で位置を受け取る方法としてこれを挙げる。iOS 26・27 で裏の記録が2～5分で止まるという開発者の報告があり、これを加えて直ったという報告もある。どちらも個人の報告で、Apple の見解は未確認。
2. 速度の精度（要件6.2）を返さない。
3. 高度を楕円体高で返し、海抜が得られない。日本では数十m高く出る。

新しい入口の `expo-location/next` は、中まで確認していない。

**Swift の範囲は「受け取ってすぐ保存する」だけにする。** 間引き、途絶の判定、集計は TypeScript に置き、Windows でテストする。

## D-04 地図：react-native-maps 1.29.11（MIT）（提案）

- iOS では Apple の地図を表示できる。部品の下限は iOS 15.1 で、SDK 58 の推奨版でもある。
- 不採用：expo-maps 58。iOS 17 以上が必要で、線や印を押した時の処理は iOS 18 以上のため、P-01 に合わない。

## D-05 データベース：expo-sqlite 58（MIT）（提案）

- Android 版と同じ表の構成（版5）にし、バックアップを相互に使えるようにする。
- Swift 側の一時保管（`recorder.db`）と本体（`app.db`）を分ける。理由は Android 版の D-04 と同じ。

## D-06 そのほかの部品（提案）

| 用途 | 部品 |
|---|---|
| 画面の移動 | expo-router |
| グラフ、再生する車、ルートだけの図 | react-native-svg 15.16.0（グラフ専用の部品は入れない） |
| 書き出し、復元 | expo-file-system、expo-sharing、expo-document-picker |
| 再生中に画面を消さない | expo-keep-awake |
| 開発用アプリ | expo-dev-client |
| テスト | jest-expo、@testing-library/react-native |

- 状態管理の部品は入れず、React の標準機能で作る。画面数が少ないため。不採用：Redux、Zustand。
- 版は SDK 58 が指定するものに合わせる。ライセンスは導入時に全件確認する。

## D-07 開発用の部品と依存関係の確認（2027-01-01）

**D-06 の表にないが加えたもの：** eslint 9.39.5、eslint-config-expo、typescript、jest、test-renderer、型定義、expo-asset（地名データの読み込み）、expo-constants・expo-linking・react-native-screens・react-native-safe-area-context（expo-router が必要とする）、expo-status-bar。react-dom は、版のずれを防ぐため 19.3.0 に固定した。eslint 9 は npm 上でサポート終了の表示があるが、Expo の設定との互換性を優先した。

**ライセンス：** `package-lock.json` の全件を機械的に集計した。大半は MIT・ISC・BSD・Apache-2.0。注意が要るのは lightningcss（MPL-2.0）、caniuse-lite（CC-BY-4.0）、node-forge（BSD-3-Clause か GPL-2.0 を選べるため BSD を選ぶ）。どれもビルド用とみているが、アプリに入らないことの確認は公開前に行う。

**脆弱性の警告：** `npm audit --omit=dev` は24件（中22、高2）。提示された `npm audit fix --force` は大きな版の変更を伴うため実行していない。多くはビルド用の部品とみているが、1件ずつの確認は未実施。公開前に見直す。

## D-08 記録モジュールと取り込みの分担（2027-01-01）

- Swift は受信した点を間引かず `recorder.db` に保存する。間引きと途絶の判定は TypeScript で行い、点と途中経過（`settings` の `import_state:<ID>`）を1つのトランザクションで保存してから、一時保管を消す。
- `recorder.db` と `app.db` は、iCloud バックアップの対象から外したフォルダに置く。
- expo-sqlite のトランザクションはほかの処理の SQL が混ざるのを防がないため、`src/data/db.ts` で順番待ちにする。
- 記録精度は、高＝最高、標準＝10m、低＝100m を iOS に求める。「低」は精度不良（50m超）の点が増えるおそれがあり、実機で見直す。
- 現在地の表示（`startPreview`）は、地図を加える手順4で作る。位置情報の説明文も、その時に直して同意を取り直す。

## D-09 アプリの識別名と確認用の端末（2027-01-01、利用者の決定）

- Bundle ID は `dev.drivelogger.ios`。公開後は変えられない。Apple への登録はまだで、使えるかは登録時に分かる。
- 実機確認は iPhone 16（iOS 27.0.1）で行う。
- Expo のアカウントは作成済み。Apple Developer Program は未登録。**Expo へのコード送信は保留。**

## D-10 画面の作り方（2027-01-01）

- つまみ、カレンダー、グラフ、ルートの図は、部品を増やさず React Native と react-native-svg で作る。選択肢と確認は iOS 標準の画面を使う。
- **共有は自作の窓口（`shareFiles`）にし、expo-sharing を外した。** expo-sharing は1ファイルずつしか渡せず、CSV の2ファイルや複数の GPX をまとめて渡せないため。
- 地図ができるまでは、通信しないルートの図（2本の指で拡大）を使う。地図を加えた後も、地図をオフにした時の表示として残す。
- 詳細画面は、記録中に毎秒読み直さないよう、操作の後だけ読み直す。
- （D-18 で変更）詳細画面の「分割」と「削除」は、Android 版の上の帯ではなく画面の下に置く。文字のボタンにしたため、帯に収まらないことと、誤って押すのを防ぐため。
- 部品のライセンス一覧の画面は、部品が確定する手順6で作る。

## D-11 ビルドを GitHub Actions の macOS で行う（2027-01-01、利用者の要望。D-02 を置き換える案）

確認した事実（2027-01-01、GitHub と Expo の公式ページ）：

- `macos-26` の Xcode は 26.6 が標準で、26.4.1 と 26.5 もある。SDK 58 の条件（26.4 以上）を満たす。26.2 では足りない。
- 無料枠は分数ではなく月 12 ドル分。macOS は1分 0.062 ドルなので、約193分になる。公開リポジトリの標準ランナーは無料。
- 無料プランの成果物の保存は 500 MB まで。

進め方：

1. `ios-simulator.yml`：署名なしでビルドし、シミュレーターで起動して画面を撮る。Apple の登録なしで、Swift のコンパイルと起動を確かめられる。
2. iPhone 用のビルド：Apple Developer Program の登録後に作る。証明書などは GitHub の Secrets に置き、リポジトリには入れない。

EAS Build は使わない。シミュレーターでは、画面を消した時の記録や電池は確かめられない。

## D-12 間接的に使う部品の版を明記する（2027-01-01 承認）

- macOS での初回のビルドは、react-native-worklets 0.15.0 が求める設定（`WORKLETS_STABLE_API_TARGET`）を Expo SDK 58 の部品が持たず、失敗した。
- 原因は、expo-router が間接的に使う3つの部品に、Expo の指定より新しい版が入っていたこと。`package.json` になかったため、`expo install --check` では見つからなかった。
- react-native-worklets 0.13.3、react-native-reanimated 4.7.1、react-native-gesture-handler 3.3 系（すべて MIT）を `package.json` に明記した。アプリのコードから直接は使わない。
- 足りない設定だけを加える案は、Expo が想定しない組み合わせが残るため採らない。

## D-13 共通の部品を src/common に置く（2027-01-01）

- シミュレーターでの初回の起動で「Unmatched Route」になった。Expo Router が、`app/` ではなく `src/app` を画面のフォルダとして使ったため。
- `src/app` を `src/common` に改めた。**`src/app` という名前のフォルダは作らない。**
- まとめ（`expo export`）はこの状態でも成功する。`tool/check_bundle.js` で、すべての画面が入っていることを Linux の段階で確かめる。

## D-14 ビルドの開始と結果の確認を自動にする（2027-01-01、利用者の要望）

- main への push でビルドを始める。公開リポジトリのため費用はかからない。
- 画面の画像、アプリのログ、エラーは `ci-results` ブランチに置き、ログインせずに読めるようにする。**公開されるため、画像に写すデータは架空のものだけにする。**
- このブランチは結果専用とし、毎回最新の1件に置き換える（このブランチだけ強制 push を使う）。

## D-15 操作のテストは XCUITest で行う（2027-01-01、利用者が作成を承認）

- Xcode に含まれ、新しい部品が要らない。他の候補の Maestro と Detox は、導入と保守が増えるため採らなかった。
- `ios/` は毎回作り直すため、テストは独立したプロジェクト `e2e/E2E.xcodeproj` に置き、Bundle ID でアプリを指定する。アプリ本体には手を加えない。
- 画面の文言で部品を探す。文言を変えたらテストも直す。
- 位置は `simctl location` で架空の経路を動かす。画面の消灯、OS による停止、電池の減り方は再現できないため、iPhone での確認の代わりにはならない。

## D-16 地図と記録画面（2027-01-01、利用者が先に作ることを承認）

- 部品は D-04 の react-native-maps 1.29.11。最初の導入から入っており、新しく加えたものはない。線は React Native の旧方式との橋渡しを使って描かれるため、React Native を上げる時は表示を確かめる。
- 地図は初期状態でオフ。「地図を表示」か設定でオンにする時に、表示範囲などが Apple に伝わることを説明して同意を得る。オフの間は、通信しないルートの図を使う。
- **現在地は地図の標準機能で示し、D-08 の `startPreview` は作らない。** Swift を増やさずに済むため。地図がオフの間は、記録していない時の現在地を取得しない。裏にある間は地図の現在地表示も止める。
- 記録していない時も現在地を取得する場面ができたため、位置情報の説明文、端末の許可画面の文、プライバシーポリシーの下書きを直し、同意を取り直す（同意の番号を2にした）。
- 記録中の線は100点ごとに分け、変わった最後の線だけを描き直す。
- 記録画面の配置は A-10、A-11、A-17、A-18、A-32、A-35 に合わせる。違いは、地図の上のボタンを印ではなく文字にしたこと（D-18 で印に変更）と、実機確認のための「直前の記録」の点の数と間隔を残したこと（確認後に外す）。GPX の共有は、詳細画面と一覧にあるため記録画面から外した。

## 参照した一次情報

- Expo：[対応表](https://docs.expo.dev/versions/latest/)、[expo-location](https://docs.expo.dev/versions/latest/sdk/location/)、[expo-maps](https://docs.expo.dev/versions/latest/sdk/maps/)、[ビルド](https://docs.expo.dev/develop/development-builds/create-a-build/)、[料金](https://expo.dev/pricing)、[提出](https://docs.expo.dev/submit/ios/)
- Apple：[裏での位置情報](https://developer.apple.com/documentation/corelocation/handling-location-updates-in-the-background)
- 開発者の報告：[裏の記録が止まる件](https://developer.apple.com/forums/thread/844579)、[地図画像の利用条件の質問](https://developer.apple.com/forums/thread/854613)

## D-17 走行の再生（2027-01-01、利用者が着手を承認）

- Android 版と同じく、車を画面の中央に固定して描き、地図の側を動かす（A-36〜A-45）。車は同じ面のデータから react-native-svg で描く（`carModel.ts`）。新しいライブラリは入れない。
- Apple の地図には縮尺の番号がないため、Android 版と同じ大きさに見えるカメラの高さを、地図の高さと縦の視野30度から計算する。視野の値は公式の説明になく、表示を見て確かめる。
- Apple の地図は、傾ける操作を切ると命令による傾きも無視する。再生中だけ操作を有効にし、指の操作は上に重ねた面で受け取る。
- 位置は画面の更新のたびに地図へ直接送り、画面の部品は値が変わった時だけ描き直す。
- 車の種類と速さは、他の画面と同じ iOS の選択肢の画面で選ぶ。
- 編集の画面を開くか、編集で経路が変わった時は、再生を閉じる。
- 印からの再生は、地図の部品の onPress を使わず、指の位置と印の位置から判定する。onPress は地図の側の判定と競合し、届かないことがあるため。
- 横向きでは、記録画面（A-32）に合わせて、詳細と編集の画面も地図と値を左右に分ける。
- 動画の公開時に隠さないよう求める表示は、Google のロゴから Apple の「マップ」に変えた。

## D-18 ボタンを Android 版と同じ印にする（2027-01-02、利用者の指示）

- Android 版で印だけのボタンは印だけに、印と文字のボタンは印と文字にする。詳細画面の「分割」と「削除」も、Android 版と同じ並びで上の帯に移す。文字をなくして帯に収まるようになったため。削除の前の確認は変えない。
- 印は、Android 版が使う Flutter 付属の Material Icons から `tool/make_icons.ps1` で形を取り出す。部品は増やさない。**付属のライセンスは CC BY 4.0 のため、設定の「出典」に示す。**
- 印だけのボタンにも、これまでと同じ読み上げの名前を付ける。Android 版にある、長押しで名前を出す機能はない。
- 編集画面の「キャンセル」は×の印にした（下から出る画面のため、Android 版の戻る矢印は使わない）。日付を選ぶ画面の「キャンセル」「決定」は文字のまま。

## D-19 下のタブを iOS 標準の部品にし、リキッドグラスにする（2027-01-02、利用者の指示）

- 導入済みの expo-router にある `NativeTabs`（`expo-router/native-tabs`）を使う。iOS 26 以降では iOS がリキッドグラスで描く。部品は増やさない。
- 代替案：expo-glass-effect で自作のタブにガラスを敷く案は、選択の動きや読み上げ、透明度の設定への対応を自分で作り続けることになるため採らない。
- 標準のタブは画面の中身に重なる。一覧と設定は最後まで送れるように余白を付け、知らせと、記録画面の開始・終了のボタンはタブの上に置く。記録画面の下の帯は、色をタブの後ろまで伸ばす。
- 印は Android 版と同じ形のまま、`tool/make_icons.ps1` で画像（`assets/tabs/`）にする。標準のタブは SVG を受け取れないため。
- 選択していない印と文字の色は iOS に任せる。iOS 25 以前では、リキッドグラスではなく従来の標準のタブになる。

## D-20 Bundle ID は `dev.drivelogger.ios` とする（2027-01-02、利用者が決定）

## D-21 グラフの切り替えを iOS 標準の部品にし、高度の注意書きを折り畳む（2027-01-02、利用者の指示）

- グラフの「距離・速度・高度」は、`UISegmentedControl` を呼ぶ小さな部品（`modules/segmented-control`）で出す。
- 代替案：`@react-native-segmented-control/segmented-control` や `@expo/ui` は導入していない部品で、必要な機能も小さいため、増やさずに自作した。
- 高度の注意書きは「高度の値について」の見出しだけを出し、押すと開く。開いた状態は保存しない。Android 版は常に出している。出るのは Android 版から取り込んだ記録だけで、iOS の記録は海抜の高さのため出ない。
- 設定画面の「時間間隔・距離間隔」も、後から利用者の指示で同じ部品に揃えた（2027-01-02）。どちらも `src/common/ui.tsx` の `Segmented` を使う。
