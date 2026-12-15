import { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Link } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Moon, Sprout, Sun } from 'lucide-react-native';
import { useThemeSwitch } from '../transitions/ThemeTransition';
import { displayFont, useThemeColors } from '../../theme/theme';
import SeedlingArt from './SeedlingArt';

export function useAuthSize() {
  const {width, height, fontScale} = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [keyboardTop,setKeyboardTop] = useState(Infinity);
  useEffect(()=>{
    if (Platform.OS === 'web') {
      const viewport=window.visualViewport;
      const resize=()=>setKeyboardTop(viewport?.scale === 1 ? viewport.height : Infinity);
      resize();
      viewport?.addEventListener('resize',resize);
      return ()=>viewport?.removeEventListener('resize',resize);
    }
    const show=Keyboard.addListener('keyboardDidShow',e=>setKeyboardTop(e.endCoordinates.screenY));
    const hide=Keyboard.addListener('keyboardDidHide',()=>setKeyboardTop(Infinity));
    return ()=>{show.remove();hide.remove();};
  },[]);
  const visible = Math.min(height, keyboardTop);
  const usable = (visible - insets.top - insets.bottom) / Math.max(1, fontScale);
  const wide = width >= 850 * Math.max(1, fontScale) || (width >= 550 && height < 510);
  return {wide, visible, short: usable < 690, tiny: usable < 555, height: usable, width, insets};
}

export function AuthStage({ children, title, description, leaving=false, mode='signin', variant='seedling', notice=null }) {
  const c = useThemeColors();
  const toggle = useThemeSwitch();
  const { wide, short:small, tiny, height, width, insets, visible } = useAuthSize();
  const short = small || (mode === 'signup' && height < 780);
  const artSize = Math.floor(wide ? Math.min(590, width * .46, height * .63) : Math.min(246, height * .28));
  const recover = mode === 'recover';
  const signup = mode === 'signup';
  const header = <View style={styles.bar}>
    <Link asChild href="/">
      <Pressable accessibilityRole="link" accessibilityLabel="HyGrow website" style={styles.brand}>
        <Sprout size={short ? 23 : 27} color={c.accent} strokeWidth={2} />
        <Text style={{fontFamily:displayFont,fontWeight:'700',fontSize:short ? 22 : 26,color:c.text}}>HyGrow</Text>
      </Pressable>
    </Link>
    <Pressable onPress={toggle} style={styles.theme} accessibilityRole="button"
      accessibilityLabel={c.isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}>
      {c.isDarkMode ? <Sun size={20} color={c.text}/> : <Moon size={20} color={c.text}/>}
    </Pressable>
  </View>;
  const mini = !wide && !tiny && ((signup && height < 735) || (mode==='admin' && short));
  const artwork = <View pointerEvents="none" aria-hidden style={[styles.art, {width:artSize, height:artSize}, !wide && !mini && styles.mobileArt, mini && styles.mini]}>
    <View style={[styles.orbit,{borderColor:c.border, borderRadius:artSize}]} />
    <View style={[styles.shadow,{backgroundColor:c.isDarkMode?'#00000055':'#643d241a'}]} />
    <SeedlingArt key={Platform.OS === 'ios' ? 'ios' : variant} variant={variant} />
  </View>;
  return <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={{flex:1, backgroundColor:c.background, ...(Platform.OS==='web' && {maxHeight:visible})}}>
    <View testID="auth-layout" style={{flex:1,flexDirection:wide?'row':'column',paddingTop:insets.top,paddingBottom:insets.bottom,
      paddingLeft:insets.left,paddingRight:insets.right}}
      {...Platform.OS==='web' && {dataSet:{hygrowAuthMode:mode,hygrowAuthPhase:leaving?'leaving':'entering'}}}>
      {wide && <View style={[styles.studio,{backgroundColor:c.isDarkMode?'#1b1b1b':c.surfaceLight,
        width:tiny?'36%':'48%',paddingHorizontal:Math.min(54,width*.038),paddingVertical:short?10:26}]}>
        {header}
        <View style={styles.scene}>{artwork}</View>
        {!tiny && <View key={variant} style={styles.signature} {...Platform.OS==='web' && {dataSet:{hygrowAuthSignature:variant}}}>
          <Text adjustsFontSizeToFit numberOfLines={1} style={{fontFamily:displayFont,fontSize:Math.min(47,width*.033),
            color:c.text,letterSpacing:-.9,fontWeight:'700',textAlign:'center'}}>
            {recover?'A fresh ':signup?(variant==='customer'?'Shop ':'Grow with '):mode==='admin'?'Team ':'Welcome '}<Text style={{fontStyle:'italic',color:c.accent}}>{recover?'start.':signup?(variant==='customer'?'fresh.':'us.'):mode==='admin'?'access.':'back.'}</Text>
          </Text>
        </View>}
      </View>}
      <View style={{flex:1, minHeight:0, minWidth:0, alignItems:'center',justifyContent:'center'}}>
        {!wide && !tiny && <View style={{width:'100%',maxWidth:510,paddingHorizontal:20,paddingTop:short?4:12}}>{header}</View>}
        <View testID="auth-viewport" style={[styles.viewport,{paddingHorizontal:width<360?16:wide?(tiny?16:36):24}]}>
          {!wide && !tiny && !mini && artwork}
          <View style={[styles.form,{maxWidth:tiny && width>520 ? 580 : 420,paddingVertical:tiny?2:short?6:18}]}
            {...Platform.OS==='web' && {dataSet:{hygrowAuthPanel:'form'}}}>
            <View style={{marginBottom:tiny?6:short?12:24,gap:6}}>
              {height>=340 && <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
              <Text role="heading" aria-level={1} style={{fontFamily:displayFont,color:c.text,fontWeight:'700',
                fontSize:tiny?26:short?29:wide?44:36,letterSpacing:-.85,flexShrink:1}}>{title}</Text>
              {mini && artwork}
              </View>}
              {description && (!signup || height>=635) && (height>440 || (recover && height>=340)) && <Text style={{color:c.textSecondary,fontSize:short?14:16,lineHeight:short?19:23}}>{description}</Text>}
            </View>
            {children}
          </View>
        </View>
      </View>
    </View>
    {notice}
  </KeyboardAvoidingView>;
}

const styles=StyleSheet.create({
  studio:{alignItems:'center'},
  bar:{width:'100%',flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  brand:{flexDirection:'row',alignItems:'center',gap:7,minHeight:44},
  theme:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  scene:{flex:1,justifyContent:'center',alignItems:'center',width:'100%'},
  art:{alignItems:'center',justifyContent:'center',flexShrink:1},
  mobileArt:{maxWidth:'100%',minHeight:0,flex:1,maxHeight:246},
  mini:{flexShrink:0,width:56,height:56},
  orbit:{position:'absolute',height:'91%',aspectRatio:1,borderWidth:1},
  shadow:{position:'absolute',bottom:'5%',aspectRatio:6,height:'6%',borderRadius:'50%'},
  signature:{paddingBottom:'4%',alignItems:'center'},
  viewport:{flex:1,width:'100%',minHeight:0,alignItems:'center',justifyContent:'center'},
  form:{width:'100%',flexShrink:0},
});
