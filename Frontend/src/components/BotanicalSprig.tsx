import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useThemeColors } from '../theme/theme';

/** A small botanical ornament. Its leaves follow the same palette as the crop artwork. */
export function BotanicalSprig({ width = 84, mirror = false }: { width?: number; mirror?: boolean }) {
  const theme = useThemeColors();
  const stem = theme.accent;
  const leaf = theme.isDarkMode ? '#78B691' : '#59956C';
  const bud = theme.isDarkMode ? '#F1BC89' : '#CC7746';
  return (
    <View pointerEvents="none" aria-hidden style={{ transform: [{ scaleX: mirror ? -1 : 1 }] }}>
      <Svg width={width} height={width * 0.72} viewBox="0 0 125 90" fill="none">
        <Path d="M98 81C73 79 44 61 33 32M64 70Q48 61 18 66M78 75Q60 56 64 31M101 81Q87 70 90 54"
          stroke={stem} strokeWidth={2} strokeLinecap="round" />
        <Path d="M44 51C19 49 14 34 13 15C30 19 46 28 44 51Z" fill={leaf} />
        <Path d="M53 65Q24 86 4 66Q29 50 53 65Z" fill={stem} fillOpacity={0.78} />
        <Path d="M64 47C53 32 56 14 76 5Q83 31 64 47Z" fill={stem} />
        <Path d="M71 65Q69 40 97 33Q92 59 71 65Z" fill={leaf} />
        <Path d="M95 74Q98 55 120 58Q114 75 95 74Z" fill={stem} fillOpacity={0.78} />
        <Path d="M44 51L25 29M64 47L71 18M71 65L88 44M50 65L20 66" stroke={theme.background}
          strokeOpacity={0.6} strokeLinecap="round" strokeWidth={1.3} />
        <Circle cx={48} cy={20} r={4} fill={bud} />
        <Circle cx={100} cy={24} r={5} fill={bud} />
        <Circle cx={110} cy={37} r={2.5} fill={bud} />
      </Svg>
    </View>
  );
}
