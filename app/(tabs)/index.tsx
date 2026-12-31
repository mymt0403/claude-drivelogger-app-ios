import { useServices } from '../../src/app/ServicesContext';
import { RecordingScreen } from '../../src/features/recording/RecordingScreen';

export default function Recording() {
  return <RecordingScreen services={useServices()} />;
}
