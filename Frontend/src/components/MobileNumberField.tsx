import { useState } from 'react';
import { FlatList, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import type { User } from '../store/slices/authSlice';
import { PressableScale } from './PressableScale';

const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : undefined;
const countries = getCountries().map(region => ({
  region, name: names?.of(region) ?? region, code: '+' + getCountryCallingCode(region),
})).sort((a, b) => a.name.localeCompare(b.name));

export function mobileNumberParts(user: User) {
  if (user.phoneRegion && user.phoneNationalNumber) return { region: user.phoneRegion, number: user.phoneNationalNumber };
  const existing = user.phone?.startsWith('+') ? parsePhoneNumberFromString(user.phone, { extract: false }) : undefined;
  return { region: existing?.country ?? 'IN', number: existing?.nationalNumber ?? user.phone ?? '' };
}

export function MobileNumberField({ region, number, onRegion, onNumber, disabled = false }: {
  region: string; number: string; onRegion: (value: string) => void; onNumber: (value: string) => void; disabled?: boolean;
}) {
  const theme = useThemeColors();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = countries.find(country => country.region === region);
  const search = query.trim().toLowerCase();
  const results = countries.filter(country => [country.name.toLowerCase(), country.region.toLowerCase(), country.code, country.code.slice(1)]
    .some(value => value.includes(search)));
  const surface = { backgroundColor: theme.surface, borderColor: theme.borderStrong };
  const textColor = { color: theme.text };
  function close() { setOpen(false); setQuery(''); }

  return <View style={styles.fields}>
    <Text style={[typography.bodySmall, textColor]}>Mobile number</Text>
    <View style={styles.row}>
      <PressableScale accessibilityRole="button" accessibilityLabel={`Country code, ${selected?.name ?? 'select a country'} ${selected?.code ?? ''}`}
        onPress={() => setOpen(true)} disabled={disabled} style={[styles.picker, surface]}>
        <Text style={[typography.body, textColor]}>{selected?.code ?? 'Code'}</Text>
        <ChevronDown size={16} color={theme.textSecondary} />
      </PressableScale>
      <TextInput accessibilityLabel="Mobile number" placeholder="National number" placeholderTextColor={theme.textMuted}
        keyboardType="phone-pad" autoComplete="tel-national" value={number} onChangeText={onNumber} maxLength={30}
        editable={!disabled} style={[styles.input, styles.number, surface, textColor]} />
    </View>
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.overlay}>
        <View accessibilityViewIsModal style={[styles.modal, surface]}>
          <View style={styles.heading}>
            <Text role="heading" style={[typography.h3, textColor]}>Country code</Text>
            <PressableScale accessibilityRole="button" onPress={close} style={styles.cancel}>
              <Text style={{ color: theme.primary }}>Cancel</Text>
            </PressableScale>
          </View>
          <TextInput accessibilityLabel="Search countries or dialing codes" placeholder="Search country or code"
            placeholderTextColor={theme.textMuted} value={query} onChangeText={setQuery} autoCorrect={false}
            style={[styles.input, surface, textColor]} />
          <FlatList data={results} keyExtractor={item => item.region} keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={[styles.option, { color: theme.textSecondary }]}>No country codes found.</Text>}
            renderItem={({ item }) => <PressableScale accessibilityRole="button" accessibilityState={{ selected: item.region === region }}
              onPress={() => { onRegion(item.region); close(); }} style={[
                styles.option, { borderBottomColor: theme.border },
                item.region === region && { backgroundColor: theme.activeTint },
              ]}>
              <Text style={[styles.country, textColor]}>{item.name}</Text>
              <Text style={[typography.bodySmall, { color: theme.textSecondary }]}>{item.code}</Text>
            </PressableScale>} />
        </View>
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  fields: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  input: { ...typography.body, minHeight: 48, borderRadius: borderRadius.md, borderWidth: 1, paddingHorizontal: spacing.sm },
  number: { flex: 1, minWidth: 0 },
  picker: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: borderRadius.md },
  overlay: { flex: 1, backgroundColor: '#0008', padding: spacing.md, alignItems: 'center', justifyContent: 'center' },
  modal: { width: '100%', maxWidth: 450, height: '75%', maxHeight: 580, padding: spacing.md, gap: spacing.sm, borderRadius: borderRadius.xl, borderWidth: 1 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cancel: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  country: { ...typography.body, flex: 1 },
});
