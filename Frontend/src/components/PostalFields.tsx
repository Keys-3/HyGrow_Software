import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import { requestCoolifyMarketplace } from '../services/coolifyMarketplace';
import { useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';
import SurfaceDialog from './SurfaceDialog';

// Keep manual selection available even when the postal directory is unreachable.
const states = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
  'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
  'West Bengal',
];

type Location = { pincode?: string; city?: string; state?: string };
type Match = Required<Location> & { areas: string[] };

function LocationMenu({ title, options, selected, onSelect, onClose, custom = false }: {
  title: string; options: string[]; selected: string; onSelect: (value: string) => void;
  onClose: () => void; custom?: boolean;
}) {
  const c = useThemeColors();
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const matches = options.filter(option => option.toLowerCase().includes(term));
  return <SurfaceDialog title={title} onClose={onClose} keyboardAware>
    <TextInput style={[s.control, { borderColor: c.borderStrong, backgroundColor: c.background, color: c.text }]}
      accessibilityLabel={custom ? 'Search states' : 'Search areas'} value={query} maxLength={100}
      placeholder={custom ? 'Search or enter a state' : 'Search areas'} placeholderTextColor={c.textMuted}
      onChangeText={setQuery} autoCorrect={false} />
    {matches.map(option => <PressableScale key={option} accessibilityRole="button" accessibilityLabel={option}
      accessibilityState={{ selected: selected === option }} onPress={() => onSelect(option)}
      style={[s.option, { borderBottomColor: c.border }]}>
      <Text style={[s.value, { color: c.text }]}>{option}</Text>
      {selected === option && <Check size={18} color={c.accent} />}
    </PressableScale>)}
    {!matches.length && !custom && <Text style={{ color: c.textSecondary }}>No matching areas.</Text>}
    {custom && term && !matches.some(option => option.toLowerCase() === term) &&
      <PressableScale accessibilityRole="button" style={s.action} onPress={() => onSelect(query.trim())}>
        <Text style={{ color: c.accent }}>Use “{query.trim()}”</Text>
      </PressableScale>}
    {custom && !!selected && !term && <PressableScale accessibilityRole="button" style={s.action} onPress={() => onSelect('')}>
      <Text style={{ color: c.accent }}>Clear state</Text>
    </PressableScale>}
  </SurfaceDialog>;
}

export function PostalFields<T extends Location>({ form, onChange, disabled, shipping, compact }: {
  form: T; onChange: (form: T) => void; disabled?: boolean; shipping?: boolean; compact?: boolean;
}) {
  const c = useThemeColors();
  const pin = form.pincode?.trim() || '';
  const [menu, setMenu] = useState<'state' | 'area'>();
  const [match, setMatch] = useState<Match>();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  // Existing saved values belong to their PIN too. Leave them untouched until it changes.
  const automatic = useRef<Location>(pin ? { city: form.city, state: form.state } : {});
  const control = [s.control, { borderColor: c.borderStrong, backgroundColor: compact ? c.surface : c.background, color: c.text }];
  const label = (name: string) => !compact && <Text style={[s.label, { color: c.text }]}>{name}</Text>;
  const update = (changes: Location) => onChange({ ...form, ...changes });

  // Use the latest draft so a response can't undo street, phone or manual city edits.
  const applyMatch = useEffectEvent((result: Match) => {
    if (disabled || pin !== result.pincode) return;
    setMatch(result);
    const changes: Location = {};
    if (!form.city?.trim()) changes.city = result.city;
    if (!form.state?.trim()) changes.state = result.state;
    automatic.current = { ...automatic.current, ...changes };
    if (Object.keys(changes).length) update(changes);
  });
  useEffect(() => {
    setMatch(undefined);
    setFailed(false);
    const valid = /^[1-9]\d{5}$/.test(pin);
    setLoading(valid);
    if (!valid) return;
    const request = new AbortController();
    const timer = setTimeout(() => {
      void requestCoolifyMarketplace<Match>('/postal-codes/' + pin, { signal: request.signal })
        .then(result => { if (!request.signal.aborted) applyMatch(result); })
        .catch(() => { if (!request.signal.aborted) setFailed(true); })
        .finally(() => { if (!request.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); request.abort(); };
  }, [pin]);

  const editPin = (value: string) => {
    const pincode = /^\d{3}\s+\d{3}$/.test(value.trim()) ? value.replace(/\s/g, '') : value;
    const changes: Location = { pincode };
    if (pincode.trim() !== pin) {
      if (automatic.current.city && automatic.current.city === form.city) changes.city = '';
      if (automatic.current.state && automatic.current.state === form.state) changes.state = '';
      automatic.current = {};
    }
    update(changes);
  };
  const areas = match?.pincode === pin && form.state === match.state ? match.areas : [];
  const chooseArea = (area: string) => {
    const city = [area, match?.city].filter(Boolean).join(', ');
    automatic.current.city = city;
    update({ city });
    setMenu(undefined);
  };
  return <View style={compact ? s.compact : s.stack}>
    <View style={s.group}>
      {label('Postal code')}
      <View style={[...control, s.row]}>
        <TextInput style={[s.input, { color: c.text }]} accessibilityLabel={shipping ? 'Shipping postal code' : 'Postal code'}
          placeholder={compact ? 'Postal code' : '6-digit PIN code'} autoComplete="postal-code" inputMode="numeric"
          placeholderTextColor={c.textMuted} editable={!disabled} maxLength={20} value={form.pincode || ''} onChangeText={editPin} />
        {loading && <ActivityIndicator accessibilityLabel="Looking up postal code" color={c.accent} />}
      </View>
      {failed && <Text accessibilityLiveRegion="polite" style={{ color: c.textSecondary }}>Enter your city and state manually.</Text>}
    </View>
    <View style={s.pair}>
      <View style={[s.group, s.half, !compact && s.wide]}>
        {label('City / area')}
        <View style={[...control, s.row, areas.length > 0 && s.withMenu]}>
          <TextInput style={[s.input, { color: c.text }]} accessibilityLabel={shipping ? 'Shipping city' : 'City'}
            placeholder="City / area" placeholderTextColor={c.textMuted} editable={!disabled} maxLength={100}
            value={form.city || ''} onChangeText={city => { automatic.current.city = undefined; update({ city }); }}
            textContentType="addressCity" autoComplete="postal-address-locality" />
          {areas.length > 0 && <PressableScale accessibilityRole="button" accessibilityLabel="Choose area"
            accessibilityState={{ expanded: menu === 'area' }} disabled={disabled} style={s.area} onPress={() => setMenu('area')}>
            {!compact && <Text style={{ color: c.accent, fontWeight: '600' }}>Area</Text>}
            <ChevronDown size={16} color={c.accent} />
          </PressableScale>}
        </View>
      </View>
      <View style={[s.group, s.half, !compact && s.wide]}>
        {label('State')}
        <PressableScale accessibilityRole="button" accessibilityLabel={shipping ? 'Shipping state' : 'State'}
          accessibilityValue={{ text: form.state || 'Select state' }} accessibilityState={{ expanded: menu === 'state' }}
          disabled={disabled} onPress={() => setMenu('state')} style={[...control, s.row]}>
          <Text numberOfLines={2} style={[s.value, { color: form.state ? c.text : c.textMuted }]}>{form.state || 'Select state'}</Text>
          <ChevronDown size={17} color={c.textSecondary} />
        </PressableScale>
      </View>
    </View>
    {menu === 'state' && <LocationMenu title="Select state or union territory" options={states} selected={form.state || ''}
      custom onClose={() => setMenu(undefined)} onSelect={state => { update({ state }); setMenu(undefined); }} />}
    {menu === 'area' && <LocationMenu title={'Areas in ' + pin} options={areas} selected={form.city?.split(', ')[0] || ''}
      onClose={() => setMenu(undefined)} onSelect={chooseArea} />}
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 14 },
  compact: { gap: 8 },
  group: { minWidth: 0, gap: 6 },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  half: { flex: 1, flexBasis: 135 },
  wide: { flexBasis: 210 },
  label: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  control: { minHeight: 46, minWidth: 0, paddingHorizontal: 12, fontSize: 16, borderRadius: 10, borderWidth: 1 },
  input: { flex: 1, minWidth: 0, fontSize: 16, minHeight: 44, padding: 0 },
  value: { flex: 1, minWidth: 0, fontSize: 16 },
  withMenu: { paddingRight: 0 },
  area: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 44, paddingHorizontal: 8, gap: 3 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth },
  action: { minHeight: 44, justifyContent: 'center' },
});
