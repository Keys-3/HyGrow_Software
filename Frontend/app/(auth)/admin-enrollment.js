import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, Redirect } from 'expo-router';
import Head from 'expo-router/head';
import { KeyRound, Mail, User } from 'lucide-react-native';

import SignupPasswords from '../../src/components/auth/SignupPasswords';
import { signupPasswordError } from '../../src/utils/signupPassword.mjs';
import { AuthStage, useAuthSize } from '../../src/components/auth/AuthStage';
import { FloatingNotice } from '../../src/components/FloatingNotice';
import { PressableScale } from '../../src/components/PressableScale';
import { SessionRestoreNotice } from '../../src/components/SessionRestoreNotice';
import useAuth, { signedInHomePath } from '../../src/hooks/useAuth';
import { coolifyMinimumPasswordLength } from '../../src/services/coolifyAccount';
import { useThemeColors } from '../../src/theme/theme';
import { isValidSignupEmail } from '../../src/utils/signupEmail.mjs';

// Deliberately unlisted. The registration API authorizes this role, not the route.
export default function AdminEnrollment() {
  const { authInitialized, authRestoreError, retryAuthRestore, isAuthenticated, user, signup } = useAuth();
  const { short, tiny, insets, width, height } = useAuthSize();
  const c = useThemeColors();
  const [name,setName] = useState('');
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [confirmation,setConfirmation] = useState('');
  const [code,setCode] = useState('');
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const pending = useRef(false);

  if (!authInitialized) return <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
  if (isAuthenticated && user) return <Redirect href={signedInHomePath(user.role)} />;

  async function submit() {
    if (pending.current) return;
    if (!name.trim()) return setError('Enter your full name.');
    if (!isValidSignupEmail(email)) return setError('Enter a valid email address.');
    const message = signupPasswordError(password, confirmation, coolifyMinimumPasswordLength);
    if (message) return setError(message);
    if (!code) return setError('Enter the administrator passcode.');
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await signup({name:name.trim(), email:email.trim().toLowerCase(), password, role:'admin', adminPasskey:code});
    } catch (err) {
      setError(err.message || 'Could not create this account.');
    } finally {
      setCode('');
      pending.current = false;
      setSaving(false);
    }
  }
  function field(label,Icon,value,setValue,props) {
    return <View style={[styles.field,{borderColor:c.borderStrong,backgroundColor:c.surface,minHeight:short?44:54}]}>
      <Icon size={18} color={c.textMuted}/>
      <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={c.textMuted}
        editable={!saving} autoCapitalize="none" autoCorrect={false} style={[styles.text,{color:c.text}]}
        value={value} onChangeText={setValue} {...props}/>
    </View>;
  }
  return <>
    {Platform.OS === 'web' && <Head><title>Administrator access | HyGrow</title><meta name="robots" content="noindex,nofollow"/></Head>}
    <AuthStage title="Admin access" description="Create an administrator account with your passcode." mode="admin"
      notice={<FloatingNotice message={error} kind="error" offset={insets.top+8} onDismiss={()=>setError('')}/>}>
      <View style={{gap:tiny?5:short?8:14}}>
        {field('Full name',User,name,setName,{autoComplete:'name',autoCapitalize:'words',maxLength:100})}
        {field('Email address',Mail,email,setEmail,{autoComplete:'email',keyboardType:'email-address',maxLength:254})}
        <SignupPasswords password={password} confirmation={confirmation} busy={saving} width={width} height={height}
          onPassword={value=>{setPassword(value);setError('');}}
          onConfirmation={value=>{setConfirmation(value);setError('');}}/>
        {field('Admin passcode',KeyRound,code,setCode,{secureTextEntry:true,autoComplete:'off',importantForAutofill:'no',maxLength:128,returnKeyType:'done',onSubmitEditing:submit})}
        <PressableScale accessibilityRole="button" accessibilityLabel="Create admin account" disabled={saving}
          onPress={submit} style={[styles.action,{backgroundColor:c.action,minHeight:short?44:54}]}>
          {saving ? <ActivityIndicator color={c.actionText}/> : <Text style={{color:c.actionText,fontWeight:'700',fontSize:16}}>Create admin account</Text>}
        </PressableScale>
      </View>
      <Link href="/login" replace asChild><Pressable accessibilityRole="link" style={styles.action}>
        <Text style={{color:c.accent,fontWeight:'700'}}>Back to sign in</Text>
      </Pressable></Link>
    </AuthStage>
  </>;
}
const styles = StyleSheet.create({
  field:{borderRadius:14,paddingHorizontal:14,flexDirection:'row',gap:8,alignItems:'center',borderWidth:1},
  text:{flex:1,minWidth:0,padding:0,fontSize:16,minHeight:42},
  action:{borderRadius:14,minHeight:44,alignItems:'center',justifyContent:'center'},
});
