import SignupPasswords from './SignupPasswords';
import { signupPasswordError } from '../../utils/signupPassword.mjs';
import { AuthStage, useAuthSize } from './AuthStage';
import { Redirect, useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useCallback, useContext, useState, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Eye, EyeOff, Mail, Lock, User as UserIcon, Tractor, ShoppingBag, MapPin, ArrowRight, ArrowLeft, CheckCircle2 } from 'lucide-react-native';
import useAuth, { signedInHomePath } from '../../hooks/useAuth';
import { coolifyMinimumPasswordLength, SignupEmailInUseError, loginCoolifyGoogle, redeemCoolifyGoogleMobile } from '../../services/coolifyAccount';
import { coolifyGoogleMobileAvailable, openCoolifyGoogleMobile } from '../../services/coolifyGoogleMobile';
import useAppStore from '../../store/useAppStore';
import CoolifyGoogleButton from '../CoolifyGoogleButton';
import { GoogleMark } from '../GoogleMark';
import { MobileNumberField } from '../MobileNumberField';
import { useThemeColors, spacing } from '../../theme/theme';
import { PressableScale } from '../PressableScale';
import { SessionRestoreNotice } from '../SessionRestoreNotice';
import { FloatingNotice } from '../FloatingNotice';
import { AuthEmailContext } from './AuthEmailContext';
import { isValidSignupEmail } from '../../utils/signupEmail.mjs';

const ROLES = [
  { key: 'farmer', label: 'Grower', icon: Tractor, description: 'IoT sensors & farm operations' },
  { key: 'customer', label: 'Customer', icon: ShoppingBag, description: 'Direct-from-farm produce market' },
];

const AUTH_EXIT_DURATION = 220;

export default function AccountForm({ screen = 'login' }) {
  const router = useRouter();
  const focused = useIsFocused();
  const { shopping } = useLocalSearchParams();
  const shopTarget = shopping === 'cart' ? '/market/cart' : shopping === 'orders' ? '/orders'
    : shopping === 'account' ? '/settings?section=account' : null;
  const themeColors = useThemeColors();
  const { width, short: small, tiny, insets, height } = useAuthSize();
  const short = small || (screen === 'signup' && height < 780);
  const styles = useMemo(() => createStyles(themeColors, short, tiny, width, screen === 'signup' && height < 635), [themeColors,short,tiny,width,screen,height]);

  const { login, signup, resetPassword, authInitialized, authRestoreError, retryAuthRestore, user, isAuthenticated } = useAuth();

  const isLoginState = screen !== 'signup';
  const resetOpen = screen === 'forgot-password';
  const [signupStep, setSignupStep] = useState(1);
  const [resetSent, setResetSent] = useState(false);

  // Login State
  const [loginEmail, setLoginEmail] = useContext(AuthEmailContext);
  const loginPasswordField = useRef(null);
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Signup State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [signupEmailError, setSignupEmailError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [role, setRole] = useState(shopTarget ? 'customer' : 'farmer');
  const [phone, setPhone] = useState('');
  const [phoneRegion, setPhoneRegion] = useState('IN');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [farmName, setFarmName] = useState('');
  const [farmLocation, setFarmLocation] = useState('');

  const [loading, setLoading] = useState(false);
  const signupPending = useRef(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleUnavailable, setGoogleUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const transitionTimer = useRef(null);
  const minimumPasswordLength = coolifyMinimumPasswordLength;

  useFocusEffect(useCallback(() => {
    setLeaving(false);
    return () => {
      clearTimeout(transitionTimer.current);
      transitionTimer.current = null;
    };
  }, []));

  const navigateAccount = (destination) => {
    if (transitionTimer.current) return;
    const target = shopTarget ? { pathname: destination, params: { shopping } } : destination;
    const navigate = () => destination === '/login' ? router.dismissTo(target) : router.push(target);
    if (Platform.OS !== 'web' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      navigate();
      return;
    }
    // Prepare the destination during the exit so a lazy route never replaces the plant with a blank screen.
    router.prefetch(target);
    setLeaving(true);
    transitionTimer.current = setTimeout(navigate, AUTH_EXIT_DURATION);
  };
  const showLogin = () => navigateAccount('/login');
  const showSignup = () => navigateAccount('/signup');

  const handleReset = async () => {
    if (loading) return;
    if (!loginEmail.trim()) {
      setError('Enter your email address.');
      return;
    }
    setError('');
    setResetSent(false);
    setLoading(true);
    try {
      await resetPassword(loginEmail);
      setResetSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async () => {
    if (loading || googleLoading) return;
    if (!loginEmail.trim() || !loginPassword) {
      setError('Please enter both email and password');
      return;
    }
    try {
      setLoading(true);
      setError('');
      await login(loginEmail.trim(), loginPassword);
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (loading || googleLoading) return;
    setError('');
    setGoogleLoading(true);
    try {
      const signupRole = isLoginState ? undefined : role;
      const authorization = await openCoolifyGoogleMobile(signupRole);
      if (authorization) useAppStore.getState().login(await redeemCoolifyGoogleMobile(authorization));
    } catch (err) {
      setError(err.message || 'Could not sign in with Google.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const canUseGoogleButton = coolifyGoogleMobileAvailable || Platform.OS === 'web';
  const renderGoogleButton = () => Platform.OS === 'web' ? (
    <View style={{ minHeight: tiny ? 44 : 60, marginTop: tiny ? -8 : 0 }}>
      {/* Google has one active credential callback. Keep prefetched forms out of it. */}
      {focused && <CoolifyGoogleButton mode={isLoginState ? 'signin' : 'signup'}
        onAvailable={() => setGoogleUnavailable(false)}
        onUnavailable={() => setGoogleUnavailable(true)}
        onError={error => setError(error.message || 'Could not sign in with Google.')}
        onCredential={async (credential, nonce) => {
          setError('');
          const account = await loginCoolifyGoogle(credential, nonce, isLoginState ? undefined : role);
          useAppStore.getState().login(account);
        }} />}
      {googleUnavailable && <View style={styles.googleStatus} pointerEvents="none">
        <Text style={styles.googleError} accessibilityLiveRegion="polite">Google sign-in is unavailable. Use email instead.</Text>
      </View>}
    </View>
  ) : (
    <PressableScale
      style={styles.googleButton}
      onPress={handleGoogleLogin}
      disabled={loading || googleLoading || !canUseGoogleButton}
      accessibilityRole="button"
      accessibilityState={{ busy: googleLoading, disabled: loading || googleLoading || !canUseGoogleButton }}
    >
      {!googleLoading && canUseGoogleButton && <GoogleMark size={17} />}
      {googleLoading ? <ActivityIndicator color={themeColors.accent} /> : <Text style={styles.googleButtonText}>
        {canUseGoogleButton ? 'Continue with Google' : 'Google sign-in unavailable in this build'}
      </Text>}
    </PressableScale>
  );

  const validateSignup = () => {
    const emailMessage = signupEmailError || (isValidSignupEmail(email) ? '' : 'Enter a valid email address.');
    setSignupEmailError(emailMessage);
    const message = !name.trim() ? 'Enter your full name.'
      : signupPasswordError(password, confirmation, minimumPasswordLength);
    setError(message);
    return !message && !emailMessage;
  };

  const handleSignup = async (skipDetails = false) => {
    if (signupPending.current || loading || googleLoading || !validateSignup()) return;
    signupPending.current = true;
    try {
      setLoading(true);
      setError('');
      await signup({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        role,
        ...(!skipDetails && {
          ...({ phoneRegion, phoneNumber: phone.trim() }),
          address: address.trim() || undefined,
          city: city.trim() || undefined,
          state: state.trim() || undefined,
          pincode: pincode.trim() || undefined,
          farm_name: role === 'farmer' ? farmName.trim() || undefined : undefined,
          farm_location: role === 'farmer' ? farmLocation.trim() || undefined : undefined,
        }),
      });
    } catch (err) {
      if (err instanceof SignupEmailInUseError) {
        setSignupEmailError(err.message);
        setSignupStep(1);
      } else {
        setError(err.message || 'Signup failed');
      }
    } finally {
      signupPending.current = false;
      setLoading(false);
    }
  };

  if (!authInitialized) {
    return <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
  }

  if (isAuthenticated && user) return <Redirect href={user.role === 'customer' && shopTarget ? shopTarget : signedInHomePath(user.role)} />;

  const busy = loading || googleLoading;
  const field = (label, value, update, Icon, props = {}, paired = false) => (
    <View style={[styles.inputWrapper,paired && styles.paired]}>
      {Icon && <Icon size={18} color={themeColors.textMuted}/>}
      <TextInput style={styles.input} accessibilityLabel={label} placeholder={label}
        placeholderTextColor={themeColors.textMuted} editable={!busy}
        value={value} onChangeText={update} {...props}/>
    </View>
  );
  const loginPasswordInput = <View style={styles.inputWrapper}>
    <Lock size={18} color={themeColors.textMuted} />
    <TextInput style={styles.input} ref={loginPasswordField} accessibilityLabel="Password"
      placeholder="Password" placeholderTextColor={themeColors.textMuted} autoCapitalize="none" autoCorrect={false}
      value={loginPassword} secureTextEntry={!showLoginPassword} autoComplete="current-password"
      onChangeText={setLoginPassword} returnKeyType="go" editable={!busy} onSubmitEditing={handleLogin} />
    <Pressable accessibilityRole="button" accessibilityLabel={showLoginPassword ? 'Hide password' : 'Show password'}
      style={styles.eyeIcon} onPress={()=>setShowLoginPassword(!showLoginPassword)}>
      {showLoginPassword ? <EyeOff color={themeColors.textSecondary} size={18}/> : <Eye color={themeColors.textSecondary} size={18}/>}
    </Pressable>
  </View>;
  const action = (label, onPress) => <PressableScale accessibilityRole="button" accessibilityLabel={label}
    onPress={onPress} disabled={busy} accessibilityState={{busy:loading,disabled:busy}} style={styles.primaryButton}>
    {loading ? <ActivityIndicator color={themeColors.actionText}/> : <>
      <Text style={styles.primaryButtonText}>{label}</Text>
      <ArrowRight size={17} color={themeColors.actionText} />
    </>}
  </PressableScale>;
  const link = (label, onPress, prefix = '') => <Pressable accessibilityRole="button"
    accessibilityLabel={label} onPress={onPress} disabled={busy} style={styles.link}>
    <Text style={styles.linkText}>{prefix}<Text style={styles.highlight}>{label}</Text></Text>
  </Pressable>;
  const advance = () => { if (!busy && validateSignup()) { Keyboard.dismiss(); setSignupStep(2); } };
  const details = !isLoginState && signupStep === 2;
  const title = resetOpen ? 'Forgot password?' : isLoginState ? 'Sign in' : !details ? 'Create account'
    : role === 'farmer' ? 'Farm details' : 'Delivery details';
  const description = resetOpen ? 'Enter your email and we’ll send a reset link.'
    : isLoginState ? shopTarget ? 'Sign in to continue shopping.' : null
    : details ? 'Step 2 of 2 · Optional details' : 'Step 1 of 2 · Choose how you’ll use HyGrow.';
  const signupEmail = field('Email address',email,value=>{setEmail(value);setSignupEmailError('');},Mail,{
    keyboardType:'email-address',autoCapitalize:'none',autoComplete:'email',autoCorrect:false,maxLength:254,
    'aria-invalid':Boolean(signupEmailError),
    onBlur:()=>{if(email.trim()&&!isValidSignupEmail(email)) setSignupEmailError('Enter a valid email address.');},
  });
  const addressFields = <>
    {role === 'farmer' && <View style={styles.row}>
      {field('Farm name',farmName,setFarmName,undefined,{maxLength:100},true)}
      {field('Farm location',farmLocation,setFarmLocation,undefined,{maxLength:200},true)}
    </View>}
    {field(role === 'farmer' ? 'Street address' : 'Delivery address',address,setAddress,MapPin,{maxLength:500,autoComplete:'street-address'})}
    <View style={styles.row}>
      {field('City',city,setCity,undefined,{maxLength:100,autoComplete:'address-level2'},true)}
      {field('State',state,setState,undefined,{maxLength:100,autoComplete:'address-level1'},true)}
      {tiny && field('Postal code',pincode,setPincode,undefined,{maxLength:20,autoComplete:'postal-code'},true)}
    </View>
    {!tiny && field('Postal code',pincode,setPincode,undefined,{maxLength:20,autoComplete:'postal-code'})}
    <MobileNumberField region={phoneRegion} number={phone} onRegion={setPhoneRegion} onNumber={setPhone} disabled={busy}/>
  </>;
  return <>
    {Platform.OS === 'web' && <Head><title>{title} | HyGrow</title></Head>}
    <AuthStage title={title} description={description} leaving={leaving} variant={isLoginState ? 'seedling' : role}
      mode={resetOpen?'recover':isLoginState?'signin':'signup'}
      notice={<FloatingNotice offset={insets.top + spacing.sm}
        message={error || (short && !isLoginState && signupEmailError) || (resetSent ? 'If this email is verified for a HyGrow password account, you’ll receive a reset link.' : '')}
        kind={error || signupEmailError ? 'error' : 'success'} onDismiss={()=>{setError('');setSignupEmailError('');setResetSent(false);}}/>}>
      <View style={styles.fields}>
        {isLoginState ? <>
          {field('Email address', loginEmail, value=>{setLoginEmail(value);setResetSent(false);},Mail,{
            keyboardType:'email-address',autoCapitalize:'none',autoCorrect:false,autoComplete:resetOpen?'email':'username',
            returnKeyType:resetOpen?'send':'next',onSubmitEditing:resetOpen?handleReset:()=>loginPasswordField.current?.focus(),
          })}
          {resetOpen ? <>
            {action(resetSent?'Resend link':'Send reset link',handleReset)}
            {link('Back to sign in',showLogin)}
          </> : <>
            {loginPasswordInput}
            <View style={styles.forgot}>{link('Forgot password?',()=>navigateAccount('/forgot-password'))}</View>
            {action('Sign in', handleLogin)}
          </>}
        </> : details ? <>
          {addressFields}
          <View style={styles.row}>
            <PressableScale accessibilityRole="button" accessibilityLabel="Back" disabled={busy} style={styles.secondary}
              onPress={()=>setSignupStep(1)}><ArrowLeft color={themeColors.text} size={17}/><Text style={styles.label}>Back</Text></PressableScale>
            <View style={{flex:1}}>{action('Create account',()=>handleSignup())}</View>
          </View>
          {link('Skip for now',()=>handleSignup(true))}
        </> : <>
          <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="How will you use HyGrow?">
            {ROLES.map(({key,label,icon:Icon,description:hint})=>{
              const selected = key===role;
              return <PressableScale key={key} style={[styles.role,selected && styles.selected]}
                accessibilityRole="radio" accessibilityLabel={label} accessibilityHint={hint}
                accessibilityState={{checked:selected}} aria-checked={selected} disabled={busy}
                onPress={()=>{setRole(key);setError('');}}>
                <Icon size={18} color={selected?themeColors.accent:themeColors.textSecondary}/>
                <Text style={[styles.label,selected && styles.highlight]}>{label}</Text>
                {selected && width>=360 && <CheckCircle2 size={16} color={themeColors.accent}/>}
              </PressableScale>;
            })}
          </View>
          {field('Full name',name,setName,UserIcon,{autoComplete:'name',maxLength:100})}
          {signupEmail}
          {Boolean(signupEmailError) && !error && !short && <Text style={styles.fieldError} accessibilityRole="alert">{signupEmailError}</Text>}
          <SignupPasswords password={password} confirmation={confirmation} busy={busy} height={height} width={width}
            onPassword={value=>{setPassword(value);setError('');}}
            onConfirmation={value=>{setConfirmation(value);setError('');}} onSubmit={advance}/>
          {action('Continue',advance)}
        </>}
      </View>
      {!resetOpen && !details && height >= 280 && <>
        {height>=310 && renderGoogleButton()}
        {isLoginState ? link('Create an account',showSignup,'New to HyGrow? ') : link('Sign in',showLogin,'Already registered? ')}
      </>}
    </AuthStage>
  </>;
}

const createStyles = (c, short, tiny, width, dense = false) => {
  const height = tiny ? 40 : dense ? 44 : short ? 46 : 54;
  const space = tiny ? 5 : dense ? 6 : short ? 10 : 14;
  const row = {flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8};
  const button = {...row, minHeight:height, borderRadius:14, paddingHorizontal:12};
  const outline = {borderColor:c.borderStrong,borderWidth:1};
  return StyleSheet.create({
    fields:{gap:space},
    inputWrapper:{...row,...outline,minHeight:height,paddingLeft:width<360?10:15,paddingRight:10,
      borderRadius:14,backgroundColor:c.surface, minWidth:0},
    paired:{flex:1,paddingHorizontal:10},
    input:{flex:1,minWidth:0,fontSize:16,color:c.text,minHeight:height-2,padding:0},
    eyeIcon:{height:tiny?38:44,width:44,marginRight:-7,alignItems:'center',justifyContent:'center'},
    fieldError:{color:c.danger,fontSize:14},
    forgot:{alignSelf:'flex-end',marginVertical:tiny?-5:short?-7:-10},
    primaryButton:{...button,backgroundColor:c.action},
    primaryButtonText:{textAlign:'center',includeFontPadding:false,color:c.actionText,fontSize:14,fontWeight:'700'},
    secondary:{...button,...outline},
    row:{...row,alignItems:'stretch'},
    role:{...button,...outline,minWidth:0,flex:1,paddingHorizontal:6,backgroundColor:c.surface},
    selected:{borderColor:c.accent,backgroundColor:c.activeTint},
    label:{color:c.text,fontSize:14,fontWeight:'700'},
    link:{alignItems:'center',justifyContent:'center',minHeight:tiny?32:44},
    linkText:{fontSize:14,color:c.textSecondary,textAlign:'center'},
    highlight:{fontWeight:'700',color:c.accent},
    googleButton:{...button,...outline,marginTop:space},
    googleButtonText:{color:c.text,fontSize:14,fontWeight:'600'},
    googleStatus:{justifyContent:'center',...StyleSheet.absoluteFill},
    googleError:{color:c.textSecondary,fontSize:14,textAlign:'center'},
  });
};
