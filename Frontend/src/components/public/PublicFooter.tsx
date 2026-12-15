import { Link } from 'expo-router';
import { Text, View } from 'react-native';
import { useThemeColors } from '../../theme/theme';
import { PressableScale } from '../PressableScale';
import { usePublicAccountDestination, usePublicPageNavigation } from './PublicPageNavigation';

export function PublicFooter() {
  const c = useThemeColors();
  const { link, warm } = usePublicPageNavigation();
  const account = usePublicAccountDestination();
  const items: [Parameters<typeof link>[0], string][] = [['/', 'HyGrow'], ['/products','Technology'], ['/blogs','Research'], ['/faq','FAQ'], ['/contact','Contact'], ['/market','Marketplace']];
  if (account.role !== 'customer') items.push([account.href, account.label]);
  if (account.role) items.push(['/orders', 'Orders']);
  if (account.role && account.role !== 'customer') items.push(['/inventory','Inventory'],['/analytics','Sensor analytics'],['/ai','AI Tools']);
  return <View style={{ flexDirection:'row', flexWrap:'wrap', columnGap:22, borderTopWidth:1, borderColor:c.border,
    paddingVertical:24, marginTop:48, width:'90%', maxWidth:1400, alignSelf:'center' }}>
    {items.map(([href, label], i) => <Link key={href} {...link(href)}>
      <PressableScale onHoverIn={() => warm(href)} onFocus={() => warm(href)}
        style={{ minHeight:44, justifyContent:'center', marginRight:i === 0 ? 'auto' : 0 }}>
        <Text style={{ fontSize:14, fontWeight:i === 0 ? '800' : '600', color:c.text }}>{label}</Text>
      </PressableScale>
    </Link>)}
  </View>;
}
