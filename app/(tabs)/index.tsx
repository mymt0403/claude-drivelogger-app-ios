import { use } from 'react';

import { ExpandedContext } from '../../src/common/ExpandedContext';
import { RecordingScreen } from '../../src/features/recording/RecordingScreen';

export default function Recording() {
  const { expanded, setExpanded } = use(ExpandedContext);
  return <RecordingScreen expanded={expanded} onExpand={setExpanded} />;
}
