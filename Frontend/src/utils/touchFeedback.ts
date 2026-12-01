import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export function playSelectionHaptic() {
  if (Platform.OS === 'android') {
    const tick = Number(Platform.Version) >= 34
      ? Haptics.AndroidHaptics.Segment_Tick
      : Haptics.AndroidHaptics.Clock_Tick;
    void Haptics.performAndroidHapticsAsync(tick).catch(() => {});
  } else if (Platform.OS === 'ios') {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  }
}
