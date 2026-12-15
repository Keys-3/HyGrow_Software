import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react-native';
import { coolifyMinimumPasswordLength } from '../../services/coolifyAccount';
import { useThemeColors } from '../../theme/theme';
import { passwordGuidance, signupChecks } from '../../utils/signupPassword.mjs';

export default function SignupPasswords({ password, confirmation, onPassword, onConfirmation, busy, onSubmit, height, width }) {
  const c = useThemeColors();
  const second = useRef(null);
  const [showFirst, setShowFirst] = useState(false);
  const [showSecond, setShowSecond] = useState(false);
  const [checked, setChecked] = useState(false);
  const [touched, setTouched] = useState(false);
  const paired = height < 430 && width >= 550;
  const compact = height < 635;
  const narrow = width < 370 || (paired && width < 640);
  const copy = [styles.copy, narrow && styles.small];
  const size = paired && height < 340 ? 36 : height < 555 ? 40 : compact ? 44 : height < 780 ? 46 : 54;
  const checks = signupChecks(password, coolifyMinimumPasswordLength);
  const match = !!confirmation && password === confirmation;
  const mismatch = !!confirmation && !match && (checked || confirmation.length >= password.length);
  const done = checks.filter(item => item.met).length;
  const complete = done === checks.length;
  const hint = 'Use at least ' + coolifyMinimumPasswordLength + ' characters with an uppercase letter, a lowercase letter and a number. Symbols are optional.';
  const feedback = mismatch ? 'Passwords do not match.' : !password
    ? 'Use ' + coolifyMinimumPasswordLength + '+ characters. Symbols are optional.'
    : complete && match ? 'Passwords match.' : passwordGuidance(checks);
  const tone = mismatch ? c.danger : complete ? c.success : c.textSecondary;

  function field(confirm) {
    const visible = confirm ? showSecond : showFirst;
    const toggle = confirm ? setShowSecond : setShowFirst;
    const label = confirm ? 'Confirm password' : 'New password';
    return <View style={[styles.field, {paddingLeft:width<360?10:15}, paired && styles.paired, { minHeight:size, backgroundColor:c.surface,
      borderColor:confirm && mismatch ? c.danger : c.borderStrong }]}>
      {!paired && <Lock size={18} color={c.textMuted}/>}
      <TextInput ref={confirm ? second : undefined} style={[styles.input, {color:c.text, minHeight:size - 2}]}
        accessibilityLabel={label} accessibilityHint={confirm ? 'Repeat the new password' : hint}
        aria-invalid={Boolean(confirm && mismatch)} placeholder={paired ? (confirm ? 'Confirm' : 'Password') : label}
        placeholderTextColor={c.textMuted} autoCapitalize="none" autoCorrect={false} editable={!busy}
        secureTextEntry={!visible} autoComplete="new-password" maxLength={128}
        value={confirm ? confirmation : password}
        onChangeText={value => { setChecked(false); (confirm ? onConfirmation : onPassword)(value); }}
        onFocus={() => setTouched(true)}
        onBlur={() => { if (confirm) setChecked(true); }}
        returnKeyType={confirm && onSubmit ? 'go' : 'next'}
        onSubmitEditing={confirm ? onSubmit : () => second.current?.focus()}/>
      {!confirm && !!password && !paired && <View style={styles.meter} aria-hidden>
        {checks.map((_, index) => <View key={index} style={[styles.segment,
          {backgroundColor:index < done ? complete ? c.success : c.accent : c.border}]} />)}
      </View>}
      <Pressable accessibilityRole="button" onPress={() => toggle(!visible)}
        accessibilityLabel={(visible ? 'Hide ' : 'Show ') + (confirm ? 'password confirmation' : 'password')}
        style={[styles.eye, {height:Math.min(size-2,44)}]}>
        {visible ? <EyeOff size={18} color={c.textSecondary}/> : <Eye size={18} color={c.textSecondary}/>}
      </Pressable>
    </View>;
  }

  const active = Boolean(touched || password || confirmation);
  const rules = active && <View style={styles.rules} accessible accessibilityLiveRegion="polite">
    {complete && !mismatch && <CheckCircle2 size={16} color={tone}/>}
    <Text style={[copy, {color:tone}]}>{feedback}</Text>
  </View>;
  return <View style={{gap:active ? (compact ? 2 : 5) : (compact ? 6 : 12)}}>
    {paired ? <><View style={styles.row}>{field(false)}{field(true)}</View>{rules}</>
      : <>{field(false)}{rules}{field(true)}</>}
  </View>;
}
const styles = StyleSheet.create({
  field:{borderWidth:1,borderRadius:14,flexDirection:'row',alignItems:'center',gap:8,paddingRight:3},
  paired:{flex:1,minWidth:0,gap:0,paddingLeft:9},
  row:{flexDirection:'row',gap:8},
  input:{flex:1,minWidth:0,fontSize:16,padding:0},
  eye:{width:44,alignItems:'center',justifyContent:'center'},
  meter:{flexDirection:'row',gap:3,alignItems:'center'},
  segment:{width:12,height:4,borderRadius:2},
  rules:{flexDirection:'row',gap:6,alignItems:'center',minHeight:21,paddingHorizontal:4},
  copy:{flexShrink:1,fontSize:14,lineHeight:18},
  small:{fontSize:12,lineHeight:16},
});
