import { ActionSheetIOS, Alert } from 'react-native';

import { locationNotice } from './notices';

/** 取り消せない操作の前に確認する。閉じた場合は false。 */
export const confirm = (title: string, message: string, action: string, cancel = 'キャンセル') =>
  new Promise<boolean>((resolve) =>
    Alert.alert(title, message, [
      { text: cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: action, onPress: () => resolve(true) },
    ]),
  );

export const confirmLocationNotice = () =>
  confirm('位置情報の利用について', locationNotice, '同意して続ける');

/** 選択肢から1つ選ぶ。閉じた場合は null。 */
export const choose = <T>(
  title: string,
  choices: readonly { label: string; value: T }[],
  message?: string,
) =>
  new Promise<T | null>((resolve) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        options: [...choices.map((c) => c.label), 'キャンセル'],
        cancelButtonIndex: choices.length,
      },
      (i) => resolve(choices[i]?.value ?? null),
    ),
  );
