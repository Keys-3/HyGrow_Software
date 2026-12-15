import { Text, View, TextInput, useWindowDimensions } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { displayFont, useThemeColors } from '../../theme/theme';
import { PressableScale } from '../PressableScale';

export function PublicIntro({ title, accent, subtitle, search, onSearch, hint }) {
  const c = useThemeColors();
  const { width } = useWindowDimensions();
  const mobile = width < 800;
  return <View style={{ flexDirection:mobile ? 'column' : 'row', alignItems:mobile ? 'stretch' : 'center',
    gap:22, paddingVertical:mobile ? 26 : 44 }}>
    <View style={{ gap:10, flexGrow:1, flexShrink:1 }}>
      <Text accessibilityRole="header" aria-level={1} style={{ color:c.text, fontFamily:displayFont, fontSize:mobile ? 36 : 54,
        fontWeight:'600', letterSpacing:mobile ? -1.4 : -2 }}>
        {title} <Text style={{ color:c.accent, fontStyle:'italic' }}>{accent}</Text>
      </Text>
      {!!subtitle && <Text style={{ color:c.textSecondary, fontSize:16, lineHeight:24, maxWidth:620 }}>{subtitle}</Text>}
    </View>
    {onSearch && <View style={{ flexDirection:'row', alignItems:'center', width:mobile ? '100%' : '36%', gap:10,
      borderRadius:14, borderColor:c.borderStrong, borderWidth:1, backgroundColor:c.surface, paddingLeft:16, paddingRight:6 }}>
      <Search size={19} color={c.textSecondary} />
      <TextInput value={search} onChangeText={onSearch} accessibilityLabel={hint} returnKeyType="search"
        placeholder={hint + '…'} placeholderTextColor={c.textMuted} style={{ minHeight:50, minWidth:0, flex:1, color:c.text, fontSize:16 }} />
      {!!search && <PressableScale accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onSearch('')}
        style={{ width:44, height:44, alignItems:'center', justifyContent:'center' }}><X size={18} color={c.text} /></PressableScale>}
    </View>}
  </View>;
}

export function Topics({ topics, active, select }) {
  const c = useThemeColors();
  return <View style={{ flexDirection:'row', flexWrap:'wrap', columnGap:16, rowGap:4, marginBottom:22, borderBottomWidth:1, borderColor:c.border }}>
    {topics.map(topic => <PressableScale key={topic} accessibilityRole="button" aria-pressed={topic === active}
      accessibilityState={{ selected:topic === active }} onPress={() => select(topic)}
      style={{ minHeight:46, minWidth:44, alignItems:'center', justifyContent:'center', borderBottomWidth:2, borderColor:active === topic ? c.accent : 'transparent' }}>
      <Text style={{ color:active === topic ? c.accent : c.textSecondary, fontSize:14, fontWeight:'700' }}>{topic}</Text>
    </PressableScale>)}
  </View>;
}

export function NoMatches({ clear }) {
  const c = useThemeColors();
  return <View style={{ alignItems:'center', gap:12, paddingVertical:42 }}>
    <Text accessibilityLiveRegion="polite" style={{ color:c.textSecondary, fontSize:16 }}>No matches in this topic.</Text>
    <PressableScale accessibilityRole="button" onPress={clear} style={{ minHeight:44, justifyContent:'center', borderRadius:12, paddingHorizontal:16, backgroundColor:c.action }}>
      <Text style={{ color:c.actionText, fontWeight:'700' }}>Clear search and filters</Text>
    </PressableScale>
  </View>;
}
