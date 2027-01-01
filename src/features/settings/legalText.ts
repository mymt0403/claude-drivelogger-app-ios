export interface LegalDocument {
  readonly title: string;
  readonly draft: boolean;
  readonly sections: readonly (readonly [heading: string, body: string])[];
}

const undecided = '公開前に記載します。';

/** 位置情報を取得する場面や、外部との通信を変えたら、必ず合わせて直す。 */
export const legalDocuments = {
  privacy: {
    title: 'プライバシーポリシー',
    draft: true,
    sections: [
      [
        '取得する情報',
        '記録中に、位置（緯度・経度）、日時、速度、高度と、それぞれの精度を取得します。一時停止中は記録しません。地図を表示している場合は、記録していない時も、アプリを開いている間は現在地を取得して地図に示します。この位置は保存しません。氏名やメールアドレスなど、利用者を直接特定する情報は求めません。',
      ],
      ['利用目的', '走行経路の表示、距離・時間・速度などの集計と、記録の書き出しに使います。'],
      [
        '保存場所と送信',
        '記録は端末の中だけに保存します。開発者のサーバーへは送信しません。広告や利用状況の分析、不具合の自動送信も行いません。iCloud などの端末のバックアップからも除外しています。',
      ],
      [
        '地図の表示',
        '地図をオンにすると、Apple の地図をインターネットから読み込みます。このとき、表示範囲、IPアドレスなどが Apple に伝わります。走行記録のデータ自体は送信しません。地図は初期状態ではオフで、設定からいつでもオフにできます。Apple による情報の扱いは https://www.apple.com/legal/privacy/jp/ をご覧ください。',
      ],
      [
        '書き出しと共有',
        '利用者が操作した場合だけ、記録（CSV・GPX）またはバックアップを、利用者が選んだ送り先や保存先に渡します。',
      ],
      [
        '地名の表示',
        '出発地と到着地点の地名は、アプリに含まれるデータを使って端末の中で求めます。',
      ],
      [
        '削除',
        '記録は一覧・詳細・設定の各画面から削除できます。アプリを削除すると、端末内の記録もすべて消えます。利用者が書き出したファイルは、アプリからは削除できません。',
      ],
      ['運営者', undecided],
      ['問い合わせ先', undecided],
    ],
  },
  terms: {
    title: '利用規約',
    draft: true,
    sections: [
      [
        '安全な利用',
        '運転中に画面を操作しないでください。操作は安全な場所に停車してから行ってください。',
      ],
      [
        '記録の正確さ',
        'GPSの受信状況や端末の設定により、位置・距離・速度・高度に誤差が生じたり、記録が途切れたりすることがあります。アプリを上へ払って終了すると、記録は中断します。正確さや、記録が必ず続くことは保証しません。',
      ],
      [
        'データの管理',
        '記録は端末の中にだけあります。端末の故障や紛失、機種変更に備えた控えは、設定の「バックアップを作成」で利用者が管理してください。',
      ],
      ['運営者', undecided],
    ],
  },
  credits: {
    title: '出典',
    draft: false,
    sections: [
      [
        '市区町村の境界',
        '「国土数値情報（行政区域データ）」（国土交通省、2025年1月1日時点）を加工して作成しました。ライセンス：CC BY 4.0\nhttps://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html',
      ],
      [
        'ボタンなどの印',
        'Google の「Material Icons」から必要な形を取り出し、座標を直して使っています。ライセンス：CC BY 4.0\nhttps://fonts.google.com/icons\nhttps://creativecommons.org/licenses/by/4.0/',
      ],
    ],
  },
} satisfies Record<string, LegalDocument>;

export type LegalId = keyof typeof legalDocuments;
