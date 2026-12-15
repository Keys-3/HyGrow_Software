import { useEffect, useState } from 'react';
import { Link } from 'expo-router';
import { Platform, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Menu, Moon, ShoppingBag, Sun, X } from 'lucide-react-native';
import { BrandIcon } from '../BrandIcon';
import { PressableScale } from '../PressableScale';
import { displayFont, useThemeColors } from '../../theme/theme';
import { useThemeSwitch } from '../transitions/ThemeTransition';
import { usePublicAccountDestination, usePublicPageNavigation } from './PublicPageNavigation';

const pages = [
  ['home', '/', 'Home'], ['products','/products','Technology'], ['blogs','/blogs','Research'],
  ['faq','/faq','FAQ'], ['contact','/contact','Contact'],
] as const;

export function PublicHeader({ activeRoute }: { activeRoute?: typeof pages[number][0] }) {
  const { warm, link, routeName, focused } = usePublicPageNavigation();
  const account = usePublicAccountDestination();
  const c = useThemeColors();
  const { top } = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const mobile = width / fontScale < 1040;
  const toggleTheme = useThemeSwitch();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!focused || !mobile) setExpanded(false);
    if (Platform.OS !== 'web' || !expanded) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpanded(false);
        document.querySelector<HTMLElement>('[data-public-page-focused="true"] [data-testid="public-menu"]')?.focus();
      }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [expanded, focused, mobile]);
  const sections = <View role="navigation" accessibilityLabel="Main navigation"
    style={{ flexDirection:'row', flexWrap:'wrap', columnGap:mobile ? 15 : 24, alignItems:'center' }}>
    {pages.map(([key, path, label]) => <Link key={key} {...link(path)}>
      <PressableScale onHoverIn={() => warm(path)} onFocus={() => warm(path)}
        {...(Platform.OS === 'web' ? { 'aria-current':activeRoute === key ? 'page' as const : undefined } : { accessibilityState:{ selected:activeRoute === key } })}
        style={{ minHeight:44, justifyContent:'center', borderBottomWidth:2, borderColor:activeRoute === key ? c.accent : 'transparent' }}>
        <Text style={{ fontSize:14, fontWeight:activeRoute === key ? '800':'600', color:activeRoute === key ? c.accent : c.textSecondary }}>{label}</Text>
      </PressableScale>
    </Link>)}
    {mobile && account.role !== 'customer' && <Link {...link('/market')}><PressableScale style={{ minHeight:44, justifyContent:'center' }}>
      <Text style={{ fontSize:14, color:c.text, fontWeight:'600' }}>Marketplace</Text>
    </PressableScale></Link>}
  </View>;
  const icon = { width:40, height:44, alignItems:'center', justifyContent:'center' } as const;
  return <View role="banner" testID={'public-header-' + routeName}
    {...(Platform.OS === 'web' && { dataSet:{ publicPageFocused:String(focused) } })}
    style={{ paddingTop:top + (mobile ? 8 : 16), paddingBottom:mobile ? 8 : 12, paddingHorizontal:mobile ? 16 : '5.8%', backgroundColor:c.background }}>
    <View style={{ width:'100%', maxWidth:1400, alignSelf:'center', flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
      {Platform.OS === 'web' && <button className="hg-skip" onClick={event => {
        const content = event.currentTarget.closest('[role="banner"]')?.parentElement?.querySelector<HTMLElement>('[data-testid="public-page-content"]');
        if (content) { content.tabIndex = -1; content.focus(); content.scrollTop = 0; }
      }}>Skip to content</button>}
      <Link {...link('/')}>
        <PressableScale accessibilityLabel="HyGrow home" style={{ flexDirection:'row', gap:7, alignItems:'center', minHeight:44, flexShrink:1 }}>
          <BrandIcon size={mobile ? 29 : 36} />
          <Text style={{ color:c.text, fontFamily:displayFont, fontWeight:'600', fontSize:mobile ? 24 : 30, letterSpacing:-1 }}>HyGrow</Text>
        </PressableScale>
      </Link>
      {!mobile && sections}
      <View style={{ flexDirection:'row', alignItems:'center', gap:mobile ? 3 : 14 }}>
        {!mobile && account.role !== 'customer' && <Link {...link('/market')}>
          <PressableScale style={{ flexDirection:'row', minHeight:44, alignItems:'center', gap:8 }}>
            <ShoppingBag size={17} color={c.text} /><Text style={{ fontSize:14,fontWeight:'600',color:c.text }}>Marketplace</Text>
          </PressableScale>
        </Link>}
        <PressableScale style={icon} accessibilityRole="button" accessibilityLabel={'Switch to ' + (c.isDarkMode ? 'light' : 'dark') + ' theme'} onPress={toggleTheme}>
          {c.isDarkMode ? <Sun size={19} color={c.text} /> : <Moon size={19} color={c.text} />}
        </PressableScale>
        <Link {...link(account.href)}>
          <PressableScale style={{ minHeight:44, paddingHorizontal:mobile ? 10 : 18, borderRadius:24, justifyContent:'center', borderWidth:1, borderColor:c.border }}>
            <Text style={{ fontWeight:'700', color:c.text, fontSize:14 }}>{account.label}</Text>
          </PressableScale>
        </Link>
        {mobile && <PressableScale testID="public-menu" accessibilityRole="button" accessibilityLabel="More links"
          accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={icon}>
          {expanded ? <X size={20} color={c.text} /> : <Menu size={20} color={c.text} />}
        </PressableScale>}
      </View>
    </View>
    {mobile && expanded && sections}
  </View>;
}
