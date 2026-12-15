import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { CircleUserRound, Package } from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { PressableScale } from './PressableScale';
import { borderRadius, buttonLabelAlignment, displayFont, typography, useThemeColors } from '../theme/theme';

export default function GuestMarketAccess({ profile = false }) {
  const section = profile ? 'account' : 'orders';
  const Icon = profile ? CircleUserRound : Package;
  const router = useRouter();
  const theme = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 440;
  const styles = useMemo(() => createStyles(theme, narrow), [theme, narrow]);
  const openAccount = pathname => router.push({ pathname, params: { shopping: section } });
  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.guestPage}>
    <View style={styles.guestPanel} testID={'guest-' + section}>
      <View style={styles.packageMark}><Icon size={32} color={theme.accent} /></View>
      <Text accessibilityRole="header" aria-level={1} style={styles.guestTitle}>{profile ? 'Your profile' : 'Your orders'}</Text>
      <Text style={styles.guestHint}>
        {profile ? 'Sign in to edit your profile and manage delivery addresses.' : 'Sign in to track deliveries and view past purchases.'}
      </Text>
      <View style={styles.guestActions} accessibilityRole="toolbar" aria-label={profile ? 'Profile access' : 'Order access'}>
        <PressableScale accessibilityRole="button" testID={section + '-sign-in'} onPress={() => openAccount('/login')}
          style={[styles.guestButton, { backgroundColor:theme.action }]}>
          <Text style={styles.buttonLabel}>Sign in</Text>
        </PressableScale>
        <PressableScale accessibilityRole="button" testID={section + '-sign-up'} onPress={() => openAccount('/signup')}
          style={[styles.guestButton, { borderWidth:1, borderColor:theme.borderStrong }]}>
          <Text style={[styles.buttonLabel, { color:theme.text }]}>Sign up</Text>
        </PressableScale>
      </View>
      <PressableScale accessibilityRole="button" style={styles.browseLink} onPress={() => router.navigate('/market')}>
        <Text style={{ color:theme.accent, fontWeight:'700' }}>Continue shopping</Text>
      </PressableScale>
    </View>
  </ScrollView>;
}

const createStyles = (theme, isMobile) => StyleSheet.create({
  buttonLabel:{ ...buttonLabelAlignment, ...typography.bodySmall, color:theme.actionText, fontWeight:'700' },
  guestPage: { flexGrow:1, alignItems:'center', justifyContent:'center', padding:16 },
  guestPanel: { width:'100%', maxWidth:530, padding:isMobile ? 20 : 36, paddingBottom:16, alignItems:'center',
    borderRadius:borderRadius.xl, backgroundColor:theme.surface, borderWidth:1, borderColor:theme.border },
  packageMark: { width:64, height:64, borderRadius:32, backgroundColor:theme.surfaceLight, alignItems:'center', justifyContent:'center' },
  guestTitle: { marginTop:18, fontFamily:displayFont, fontWeight:'700', color:theme.text, fontSize:isMobile ? 26 : 32, textAlign:'center' },
  guestHint: { marginTop:10, maxWidth:330, fontSize:16, lineHeight:24, color:theme.textSecondary, textAlign:'center' },
  guestActions: { marginTop:24, width:'100%', maxWidth:360, flexDirection:isMobile ? 'column' : 'row', gap:10 },
  guestButton: { flexGrow:1, minHeight:48, padding:10, borderRadius:borderRadius.md, justifyContent:'center', alignItems:'center' },
  browseLink: { minHeight:44, justifyContent:'center', marginTop:8 },
});
