import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { DeviceCropWorkspace } from '../../src/components/DeviceCropWorkspace';
import PlantLogsCatalog from '../../src/components/PlantLogsCatalog';

export default function PlantLogsRoute({ isDetail = false }) {
  const router = useRouter();
  const { mode, deviceId, cycleId, view } = useLocalSearchParams();
  if (!isDetail && (deviceId !== undefined || cycleId !== undefined || mode === 'paired')) {
    return <Redirect href={{ pathname: '/plant-log', params: { mode, deviceId, cycleId, view } }} />;
  }
  return <DeviceCropWorkspace isDetail={isDetail}
    renderCatalog={props => <PlantLogsCatalog crops={[]} emptyMessage="Pair a device to start tracking a crop."
          emptyAction={{ label: 'Add device', onPress: () => router.push('/manage-devices') }}
          {...props?.managedCatalog} />} />;
}
