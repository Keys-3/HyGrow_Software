import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, ChevronDown, Sprout } from 'lucide-react-native';

import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { CROP_OPTIONS, getCropImage } from '../utils/cropImages';
import { getCropPresetKey } from '../utils/plantThresholds';
import { playSelectionHaptic } from '../utils/touchFeedback';
import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';

export type CropChoice = typeof CROP_OPTIONS[number]['key'] | 'custom' | null;

interface Props {
  choice: CropChoice;
  name: string;
  onChoose: (choice: Exclude<CropChoice, null>, name: string) => void;
  onChangeName: (name: string) => void;
  disabled?: boolean;
}

const choices = [...CROP_OPTIONS, { key: 'custom', name: 'Custom' }] as const;

export default function CropPicker({ choice, name, onChoose, onChangeName, disabled }: Props) {
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filter = query.trim().toLowerCase();
  const alias = getCropPresetKey(filter);
  const options = choices.filter(option => !filter || option.key === 'custom' || option.key === alias || option.name.toLowerCase().includes(filter));
  const label = choice === 'custom' ? 'Custom' : name || 'Choose a crop';
  const image = choice && choice !== 'custom' ? getCropImage(name) : undefined;

  return <View style={styles.group}>
    <Text style={styles.label}>Crop</Text>
    <PressableScale accessibilityRole="button" accessibilityLabel={'Crop, ' + label}
      accessibilityState={{ expanded: open }} disabled={disabled} onPress={() => { setQuery(''); setOpen(value => !value); }} style={styles.trigger}>
      {image ? <SafeImage source={image} style={styles.thumbnail} resizeMode="cover" /> : <Sprout size={18} color={theme.accent} />}
      <Text style={styles.optionText} numberOfLines={1}>{label}</Text>
      <ChevronDown size={17} color={theme.textSecondary} />
    </PressableScale>
    {open && <View style={styles.options}>
      <TextInput accessibilityLabel="Search crops" placeholder="Search crops" placeholderTextColor={theme.textMuted}
        autoCapitalize="none" autoCorrect={false} value={query} onChangeText={setQuery} style={styles.input} />
      {options.map(option => {
        const selected = option.key === choice;
        const thumbnail = option.key === 'custom' ? undefined : getCropImage(option.name);
        return <PressableScale key={option.key} accessibilityRole="button" accessibilityLabel={option.name}
          accessibilityState={{ selected }} disabled={disabled} style={[styles.option, selected && styles.selected]}
          onPress={() => {
            if (!selected) {
              playSelectionHaptic();
              onChoose(option.key, option.key === 'custom' ? '' : option.name);
            }
            setOpen(false);
          }}>
          {thumbnail ? <SafeImage source={thumbnail} style={styles.thumbnail} resizeMode="cover" /> : <Sprout size={18} color={theme.accent} />}
          <Text style={styles.optionText}>{option.name}</Text>
          {selected && <Check size={17} color={theme.accent} />}
        </PressableScale>;
      })}
    </View>}
    {choice === 'custom' && <TextInput accessibilityLabel="Custom crop name" placeholder="Custom crop name"
      placeholderTextColor={theme.textMuted} value={name} onChangeText={onChangeName} editable={!disabled}
      autoCapitalize="words" maxLength={100} style={styles.input} />}
  </View>;
}

function createStyles(theme: ReturnType<typeof useThemeColors>) {
  const control = { minHeight: 44, gap: spacing.sm, borderRadius: borderRadius.md, paddingHorizontal: spacing.sm };
  return StyleSheet.create({
    group: { gap: spacing.xs },
    label: { ...typography.bodySmall, fontWeight: '700', color: theme.text },
    trigger: { ...control, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface },
    input: { ...control, ...typography.body, borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface, color: theme.text },
    options: { padding: spacing.xs, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    option: { ...control, flexDirection: 'row', alignItems: 'center' },
    selected: { backgroundColor: theme.surface },
    optionText: { ...typography.bodySmall, color: theme.text, flex: 1 },
    thumbnail: { width: 30, height: 30, borderRadius: borderRadius.sm, backgroundColor: theme.surfaceLight },
  });
}
