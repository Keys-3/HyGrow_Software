import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Activity, Droplets, Zap, Wind } from 'lucide-react-native';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';

const channels = [
  { Icon: Zap, label: 'Dissolved solids', sensor: 'tds' },
  { Icon: Droplets, label: 'Acidity (pH)', sensor: 'ph' },
  { Icon: Activity, label: 'Water temperature', sensor: 'waterTemp' },
  { Icon: Wind, label: 'Air conditions', sensor: 'vpd' },
] as const;

export function HeroBotanicalVisual() {
  const theme = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 440;
  return (
    <View style={[styles.container, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.photo}>
        <Image source={require('../../assets/images/slide3.jpg')} resizeMode="cover"
          accessibilityLabel="Hydroponic growing channels and sensor displays" style={styles.image} />
      </View>
      <View style={[styles.channels, narrow && styles.compact]}>
        {channels.map(({ Icon, label, sensor }) => (
          <View key={sensor} style={styles.channel}>
            <Icon size={17} color={theme.sensor[sensor]} />
            <Text style={[styles.label, { color: theme.textSecondary, fontSize: narrow ? 12 : 14 }]}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

// The interactive samples are exclusive to the public web homepage.
export function SensorSamples() { return null; }

const styles = StyleSheet.create({
  container: { width: '100%', maxWidth: 580, borderRadius: borderRadius.xxl, borderWidth: 1, overflow: 'hidden' },
  image: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  photo: { width: '100%', aspectRatio: 1.22 },
  channels: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, padding: spacing.lg },
  compact: { padding: 12, rowGap: 10 },
  channel: { width: '50%', paddingRight: spacing.xs, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  label: { fontWeight: '600', flexShrink: 1 },
});
