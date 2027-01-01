import { createContext } from 'react';

/** 記録画面の地図を、画面いっぱいに広げているか。タブを隠すため、タブの外側で持つ。 */
export const ExpandedContext = createContext<{
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
}>({ expanded: false, setExpanded: () => {} });
