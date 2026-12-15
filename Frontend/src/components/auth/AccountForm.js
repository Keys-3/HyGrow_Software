import { BrandIcon } from '../BrandIcon';
import { Link, Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCallback, useContext, useState, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Eye, EyeOff, Mail, Lock, User as UserIcon, Tractor, ShoppingBag, MapPin, Warehouse, Shield, ArrowRight, ArrowLeft, CheckCircle2 } from 'lucide-react-native';
import useAuth, { signedInHomePath } from '../../hooks/useAuth';
import { coolifyMinimumPasswordLength, SignupEmailInUseError, loginCoolifyGoogle, redeemCoolifyGoogleMobile } from '../../services/coolifyAccount';
import { coolifyGoogleMobileAvailable, openCoolifyGoogleMobile } from '../../services/coolifyGoogleMobile';
import useAppStore from '../../store/useAppStore';
import CoolifyGoogleButton from '../CoolifyGoogleButton';
import { GoogleMark } from '../GoogleMark';
import { MobileNumberField } from '../MobileNumberField';
import { borderRadius, buttonLabelAlignment, displayFont, useThemeColors, spacing } from '../../theme/theme';
import { PressableScale } from '../PressableScale';
import { SessionRestoreNotice } from '../SessionRestoreNotice';
import { FloatingNotice } from '../FloatingNotice';
import { AuthEmailContext } from './AuthEmailContext';
import { isValidSignupEmail } from '../../utils/signupEmail.mjs';

const ROLES = [
  { key: 'farmer', label: 'Farmer / Grower', icon: Tractor, description: 'IoT sensors & farm operations' },
  { key: 'customer', label: 'Customer', icon: ShoppingBag, description: 'Direct-from-farm produce market' },
  { key: 'admin', label: 'Admin', icon: Shield, description: 'Requires an admin passkey' },
];

const AUTH_EXIT_DURATION = 220;

export default function AccountForm({ screen = 'login' }) {
  const router = useRouter();
  const { shopping } = useLocalSearchParams();
  const shopTarget = shopping === 'cart' ? '/market/cart' : shopping === 'orders' ? '/orders'
    : shopping === 'account' ? '/settings?section=account' : null;
  const themeColors = useThemeColors();
  const { width, fontScale = 1 } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isMobile = width < 600;
  const splitLayout = width >= 1040 * Math.max(fontScale, 1);
  const showHomeLink = Platform.OS === 'web' && width >= 768;
  const styles = useMemo(() => createStyles(themeColors, isMobile), [themeColors, isMobile]);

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
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [role, setRole] = useState(shopTarget ? 'customer' : 'farmer');
  const [adminPasskey, setAdminPasskey] = useState('');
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
    <View style={{ minHeight: Math.max(44, 34 * fontScale) + spacing.md }}>
      <CoolifyGoogleButton mode={isLoginState ? 'signin' : 'signup'}
        onAvailable={() => setGoogleUnavailable(false)}
        onUnavailable={() => setGoogleUnavailable(true)}
        onError={error => setError(error.message || 'Could not sign in with Google.')}
        onCredential={async (credential, nonce) => {
          setError('');
          const account = await loginCoolifyGoogle(credential, nonce, isLoginState ? undefined : role);
          useAppStore.getState().login(account);
        }} />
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
      : password.length < minimumPasswordLength ? `Choose a password with at least ${minimumPasswordLength} characters.`
      : role === 'admin' && !adminPasskey ? 'Enter the admin passkey.'
      : '';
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
        ...(role === 'admin' && { adminPasskey }),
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

  const renderRoleSpecificFields = () => {
    const fields = [
      ...(role === 'farmer' ? [
        { label: 'Farm name', value: farmName, setValue: setFarmName, icon: Warehouse, maxLength: 100 },
        { label: 'Farm location', value: farmLocation, setValue: setFarmLocation, icon: MapPin, maxLength: 200 },
      ] : []),
      { label: role === 'farmer' ? 'Street address' : 'Delivery address', value: address, setValue: setAddress, icon: MapPin, maxLength: 500, autoComplete: 'street-address' },
      { label: 'City', value: city, setValue: setCity, maxLength: 100, autoComplete: 'address-level2' },
      { label: 'State', value: state, setValue: setState, maxLength: 100, autoComplete: 'address-level1' },
      { label: 'Postal code', value: pincode, setValue: setPincode, maxLength: 20, autoComplete: 'postal-code' },
      ...([]),
    ];
    return (
      <View style={styles.fieldsGroup}>
        {fields.map(({ label, value, setValue, icon: Icon, ...options }) => (
          <View key={label} style={styles.inputWrapper}>
            {Icon && <Icon size={18} color={themeColors.textMuted} style={styles.inputIcon} />}
            <TextInput
              accessibilityLabel={label}
              style={[styles.inputWithIcon, !Icon && styles.inputWithoutIcon]}
              placeholder={label}
              placeholderTextColor={themeColors.textMuted}
              value={value}
              onChangeText={setValue}
              {...options}
            />
          </View>
        ))}
        {<MobileNumberField region={phoneRegion} number={phone} onRegion={setPhoneRegion}
          onNumber={setPhone} disabled={loading} />}
      </View>
    );
  };

  const title = resetOpen ? 'Forgot password' : isLoginState ? 'Sign in' : signupStep === 1 ? 'Create account'
    : role === 'farmer' ? 'Farm details' : 'Delivery details';
  const welcomeTitle = resetOpen ? 'Get back to your account' : isLoginState ? 'Welcome back' : 'Welcome to HyGrow';
  const welcomeDescription = resetOpen ? 'We’ll help you get back to your HyGrow workspace.'
    : 'Monitor your hydroponic crops or shop for fresh produce from local growers.';
  const FormViewport = splitLayout ? ScrollView : View;
  const formViewportProps = splitLayout ? {
    style: styles.formViewport,
    contentContainerStyle: styles.formViewportContent,
    keyboardShouldPersistTaps: 'handled',
  } : {};

  return (
    <>
      <Head><title>{title} | HyGrow</title></Head>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[styles.centeredContainer, {
            paddingTop: insets.top + (isMobile ? spacing.lg : spacing.xl),
            paddingBottom: insets.bottom + spacing.lg,
          }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={[styles.authLayout, splitLayout && styles.splitLayout, splitLayout && isLoginState && styles.signInLayout]}
            testID="auth-layout" {...(Platform.OS === 'web' && {
              dataSet: { hygrowAuthMode: isLoginState ? 'signin' : 'signup',
                hygrowAuthPhase: leaving ? 'leaving' : 'entering', hygrowAuthWide: String(splitLayout) },
            })}>
            <View style={[styles.welcomePanel, splitLayout && styles.welcomePanelWide]}
              {...(Platform.OS === 'web' && { dataSet: { hygrowAuthPanel: 'welcome' } })}>
              <View style={styles.welcomePhoto}>
                <Image accessible={false} source={require('../../../assets/images/slide2.jpg')}
                  resizeMode="cover" style={styles.welcomeImage} />
                <View style={styles.welcomeBrand}>
                  <BrandIcon size={28} />
                  <Text style={styles.welcomeBrandText}>HyGrow</Text>
                </View>
              </View>
              <View style={styles.welcomeCopy}>
                <Text style={[styles.welcomeTitle, splitLayout && styles.welcomeTitleWide]}>{welcomeTitle}</Text>
                <Text style={styles.welcomeDescription}>{welcomeDescription}</Text>
                {!resetOpen && (isLoginState || signupStep === 1) && <View style={styles.welcomeAccount}>
                  <Text style={styles.welcomeDescription}>{isLoginState ? 'New to HyGrow?' : 'Already have an account?'}</Text>
                  <PressableScale accessibilityRole="button" style={styles.welcomeAction}
                    disabled={leaving || loading} onPress={isLoginState ? showSignup : showLogin}>
                    <Text style={styles.welcomeActionText}>{isLoginState ? 'Sign up' : 'Sign in'}</Text>
                    <ArrowRight size={16} color={themeColors.accent} />
                  </PressableScale>
                </View>}
              </View>
            </View>
            <View style={[styles.cardWrapper, splitLayout && styles.formColumn]}
              {...(Platform.OS === 'web' && { dataSet: { hygrowAuthPanel: 'form' } })}>
            <FormViewport {...formViewportProps}>
            {isLoginState ? (
            <View style={[styles.cardFace, splitLayout && styles.cardFaceWide]}
              {...(Platform.OS === 'web' && !splitLayout && { dataSet: { hygrowPanel: 'true' } })}>
            <View style={styles.cardInner}>
              <View style={styles.scrollContent}>
                {/* Logo & Header */}
                <View style={styles.header}>
                  <Text role="heading" aria-level={1} style={styles.title}>{title}</Text>
                  <Text style={styles.subtitle}>{resetOpen ? 'Enter your account email to get a password reset link.' : 'Use the email and password you chose at signup.'}</Text>
                </View>

                {/* Form Fields */}
                <View style={styles.formContent}>
                  <View style={styles.inputWrapper}>
                    <Mail size={18} color={themeColors.textMuted} style={styles.inputIcon} />
                    <TextInput
                      style={styles.inputWithIcon}
                      accessibilityLabel="Email address"
                      placeholder="Email address"
                      placeholderTextColor={themeColors.textMuted}
                      value={loginEmail}
                      onChangeText={value => {
                        setLoginEmail(value);
                        if (resetOpen) setResetSent(false);
                      }}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete={resetOpen ? "email" : "username"}
                      editable={!loading && !googleLoading}
                      returnKeyType={resetOpen ? 'send' : 'next'}
                      onSubmitEditing={resetOpen ? handleReset : () => loginPasswordField.current?.focus()}
                    />
                  </View>

                  {resetOpen ? (
                    <>
                      <PressableScale
                        style={styles.primaryButton}
                        onPress={handleReset}
                        disabled={loading}
                        accessibilityRole="button"
                        accessibilityState={{ busy: loading }}
                      >
                        <Text style={styles.primaryButtonText}>{loading ? 'Sending…' : 'Send reset link'}</Text>
                      </PressableScale>
                      <Pressable onPress={showLogin} disabled={loading} style={styles.resetAction} accessibilityRole="button">
                        <Text style={styles.switchModeHighlight}>Back to sign in</Text>
                      </Pressable>
                    </>
                  ) : (
                  <>
                  <View style={styles.inputWrapper}>
                    <Lock size={18} color={themeColors.textMuted} style={styles.inputIcon} />
                    <TextInput
                      style={[styles.inputWithIcon, { paddingRight: 44 }]}
                      ref={loginPasswordField}
                      accessibilityLabel="Password"
                      placeholder="Password"
                      placeholderTextColor={themeColors.textMuted}
                      value={loginPassword}
                      onChangeText={setLoginPassword}
                      secureTextEntry={!showLoginPassword}
                      autoComplete="current-password"
                      editable={!loading && !googleLoading}
                      returnKeyType="go"
                      onSubmitEditing={handleLogin}
                    />
                    <Pressable
                      onPress={() => setShowLoginPassword(!showLoginPassword)}
                      style={styles.eyeIcon}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={showLoginPassword ? 'Hide password' : 'Show password'}
                    >
                      {showLoginPassword ? (
                        <EyeOff color={themeColors.textMuted} size={18} />
                      ) : (
                        <Eye color={themeColors.textMuted} size={18} />
                      )}
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() => router.push('/forgot-password')}
                    disabled={loading || googleLoading}
                    style={[styles.resetAction, styles.forgotAction]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.switchModeHighlight}>Forgot password?</Text>
                  </Pressable>

                  {/* Sign In Button */}
                  <PressableScale
                    style={styles.primaryButton}
                    onPress={handleLogin}
                    disabled={loading || googleLoading}
                    activeScale={0.97}
                    accessibilityRole="button"
                  >
                    {loading ? (
                      <ActivityIndicator color={themeColors.actionText} />
                    ) : (
                      <View style={styles.buttonInner}>
                        <Text style={styles.primaryButtonText}>Sign in</Text>
                        <ArrowRight size={16} color={themeColors.actionText} />
                      </View>
                    )}
                  </PressableScale>

                  {renderGoogleButton()}

                  {!splitLayout && <Pressable onPress={showSignup} style={styles.switchModeButton} accessibilityRole="button">
                    <Text style={styles.switchModeText}>
                      New to HyGrow? <Text style={styles.switchModeHighlight}>Create an account</Text>
                    </Text>
                  </Pressable>}
                  </>
                  )}
                </View>
              </View>
            </View>
          </View>
          ) : (
          <View style={[styles.cardFace, splitLayout && styles.cardFaceWide]}
            {...(Platform.OS === 'web' && !splitLayout && { dataSet: { hygrowPanel: 'true' } })}>
            <View style={styles.cardInner}>
              <View style={styles.scrollContent}>
                {/* Header */}
                <View style={styles.header}>
                  <Text role="heading" aria-level={1} style={styles.title}>{title}</Text>
                  <Text style={styles.subtitle}>{role === 'admin' ? 'Administrator credentials' : signupStep === 1 ? 'Step 1 of 2 · Credentials' : 'Step 2 of 2 · Optional details'}</Text>
                  {role !== 'admin' && <View style={styles.stepTrack} aria-hidden>
                    <View style={[styles.stepSegment, styles.stepComplete]} />
                    <View style={[styles.stepSegment, signupStep === 2 && styles.stepComplete]} />
                  </View>}
                </View>

                <View style={styles.formContent}>
                  {signupStep === 1 ? (
                    <>
                      {/* Role Selector */}
                      <Text style={styles.inputGroupLabel}>How will you use HyGrow?</Text>
                      <View style={styles.roleContainer} accessibilityRole="radiogroup" accessibilityLabel="How will you use HyGrow?">
                        {ROLES.map((r) => {
                          const IconComponent = r.icon;
                          const isActive = role === r.key;
                          return (
                            <PressableScale
                              key={r.key}
                              style={[styles.roleCard, isActive && styles.roleCardActive]}
                              onPress={() => { setRole(r.key); setError(''); if (r.key !== 'admin') setAdminPasskey(''); }}
                              activeScale={0.97}
                              accessibilityRole="radio"
                              accessibilityLabel={r.label}
                              accessibilityHint={r.description}
                              aria-checked={isActive}
                            >
                              <View style={[styles.roleIconWrap, isActive && styles.roleIconWrapActive]}>
                                <IconComponent size={20} color={isActive ? '#10B981' : themeColors.textMuted} />
                              </View>
                              <Text style={[styles.roleLabel, isActive && styles.roleLabelActive]}>
                                {r.label}
                              </Text>
                            </PressableScale>
                          );
                        })}
                      </View>

                      <Text style={styles.roleDescription}>{ROLES.find(option => option.key === role)?.description}</Text>
                      <View style={styles.inputWrapper}>
                        <UserIcon size={18} color={themeColors.textMuted} style={styles.inputIcon} />
                        <TextInput
                          style={styles.inputWithIcon}
                          accessibilityLabel="Full name"
                          placeholder="Full name"
                          placeholderTextColor={themeColors.textMuted}
                          value={name}
                          onChangeText={setName}
                          autoComplete="name"
                          maxLength={100}
                        />
                      </View>

                      <View style={styles.inputWrapper}>
                        <Mail size={18} color={themeColors.textMuted} style={styles.inputIcon} />
                        <TextInput
                          style={styles.inputWithIcon}
                          accessibilityLabel="Email address"
                          placeholder="Email address"
                          placeholderTextColor={themeColors.textMuted}
                          value={email}
                          onChangeText={value => { setEmail(value); setSignupEmailError(''); }}
                          onBlur={() => {
                            if (email.trim() && !isValidSignupEmail(email)) setSignupEmailError('Enter a valid email address.');
                          }}
                          editable={!loading && !googleLoading}
                          aria-invalid={Boolean(signupEmailError)}
                          keyboardType="email-address"
                          autoCapitalize="none"
                          autoComplete="email"
                          maxLength={254}
                        />
                      </View>
                      {!!signupEmailError && <Text accessibilityLiveRegion="polite" style={styles.signupEmailError}>{signupEmailError}</Text>}

                      <View style={styles.row}>
                        <View style={[styles.inputWrapper, { flex: isMobile ? undefined : 1, flexGrow: isMobile ? 0 : 1, flexShrink: isMobile ? 0 : 1, flexBasis: isMobile ? 'auto' : 0, marginRight: isMobile ? 0 : spacing.sm }]}>
                          <Lock size={16} color={themeColors.textMuted} style={styles.inputIcon} />
                          <TextInput
                            style={[styles.inputWithIcon, { paddingRight: 44 }]}
                            accessibilityLabel="New password"
                            placeholder={`Password (${minimumPasswordLength}+)`}
                            placeholderTextColor={themeColors.textMuted}
                            value={password}
                            onChangeText={setPassword}
                            secureTextEntry={!showSignupPassword}
                            autoComplete="new-password"
                            maxLength={128}
                          />
                          <Pressable onPress={() => setShowSignupPassword(value => !value)} hitSlop={8}
                            accessibilityRole="button" accessibilityLabel={showSignupPassword ? 'Hide password' : 'Show password'}
                            style={styles.eyeIcon}>
                            {showSignupPassword ? <EyeOff size={18} color={themeColors.textMuted} /> : <Eye size={18} color={themeColors.textMuted} />}
                          </Pressable>
                        </View>
                      </View>

                      {role === 'admin' && <View style={styles.inputWrapper}>
                        <Shield size={16} color={themeColors.textMuted} style={styles.inputIcon} />
                        <TextInput
                          style={styles.inputWithIcon}
                          accessibilityLabel="Admin passkey"
                          placeholder="Admin passkey"
                          placeholderTextColor={themeColors.textMuted}
                          value={adminPasskey}
                          onChangeText={setAdminPasskey}
                          secureTextEntry
                          autoCapitalize="none"
                          autoCorrect={false}
                          autoComplete="off"
                          maxLength={128}
                        />
                      </View>}
                      <PressableScale
                        style={styles.primaryButton}
                        onPress={() => {
                          if (role === 'admin') void handleSignup(true);
                          else if (validateSignup()) setSignupStep(2);
                        }}
                        disabled={loading || googleLoading}
                        accessibilityRole="button"
                        activeScale={0.97}
                      >
                        {loading ? <ActivityIndicator color={themeColors.actionText} /> : (
                          <View style={styles.buttonInner}>
                            <Text style={styles.primaryButtonText}>{role === 'admin' ? 'Create admin account' : 'Continue'}</Text>
                            <ArrowRight size={16} color={themeColors.actionText} />
                          </View>
                        )}
                      </PressableScale>
                    </>
                  ) : (
                    <>
                      {renderRoleSpecificFields()}

                      <View style={[styles.row, { marginTop: spacing.md }]}>
                        <PressableScale
                          style={[styles.secondaryButton, { flex: isMobile ? undefined : 1, flexGrow: isMobile ? 0 : 1, flexShrink: isMobile ? 0 : 1, flexBasis: isMobile ? 'auto' : 0, marginRight: isMobile ? 0 : spacing.sm }]}
                          onPress={() => setSignupStep(1)}
                          disabled={loading}
                          accessibilityRole="button"
                          activeScale={0.97}
                        >
                          <View style={styles.buttonInner}>
                            <ArrowLeft size={16} color={themeColors.text} />
                            <Text style={styles.secondaryButtonText}>Back</Text>
                          </View>
                        </PressableScale>

                        <PressableScale
                          style={[styles.primaryButton, { flex: 2 }]}
                          onPress={() => handleSignup()}
                          disabled={loading}
                          accessibilityRole="button"
                          activeScale={0.97}
                        >
                          {loading ? (
                            <ActivityIndicator color={themeColors.actionText} />
                          ) : (
                            <View style={styles.buttonInner}>
                              <Text style={styles.primaryButtonText}>Create account</Text>
                              <CheckCircle2 size={16} color={themeColors.actionText} />
                            </View>
                          )}
                        </PressableScale>
                      </View>
                      <Pressable onPress={() => handleSignup(true)} disabled={loading}
                        style={styles.switchModeButton} accessibilityRole="button" accessibilityLabel="Skip details and create account">
                        <Text style={styles.switchModeHighlight}>Skip for now</Text>
                      </Pressable>
                    </>
                  )}

                  {signupStep === 1 && role !== 'admin' && renderGoogleButton()}

                  {/* Switch to Sign In */}
                  {signupStep === 1 && !splitLayout && (
                    <Pressable onPress={showLogin} style={styles.switchModeButton} accessibilityRole="button">
                      <Text style={styles.switchModeText}>
                        Already registered? <Text style={styles.switchModeHighlight}>Sign in</Text>
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </View>
          </View>
            )}
            </FormViewport>
            </View>
          </View>
          {showHomeLink && <Link href="/" asChild>
            <Pressable accessibilityRole="link" style={styles.homeLink}>
              <ArrowLeft size={16} color={themeColors.accent} />
              <Text style={styles.homeLinkText}>HyGrow website</Text>
            </Pressable>
          </Link>}
        </ScrollView>
        <FloatingNotice offset={insets.top + spacing.sm}
          message={error || (resetSent ? 'If this email is verified for a HyGrow password account, you’ll receive a reset link.' : '')}
          kind={error ? 'error' : 'success'} onDismiss={() => { setError(''); setResetSent(false); }} />
      </KeyboardAvoidingView>
    </>
  );
}

const createStyles = (colors, isMobile) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.highlight,
    },
    centeredContainer: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: isMobile ? 16 : spacing.lg,
    },
    homeLink: {
      minHeight: 44,
      marginTop: spacing.md,
      flexDirection: 'row',
      gap: spacing.sm,
      justifyContent: 'center',
      alignItems: 'center',
    },
    homeLinkText: { ...buttonLabelAlignment, color: colors.accent, fontWeight: '600', flexShrink: 1 },
    authLayout: { width: '100%', maxWidth: 560, gap: spacing.md },
    splitLayout: { maxWidth: 1120, height: 650, flexDirection: 'row', alignItems: 'stretch', gap: spacing.lg },
    signInLayout: { flexDirection: 'row-reverse' },
    welcomePanel: { overflow: 'hidden', borderWidth: 1, borderColor: colors.border,
      borderRadius: isMobile ? 18 : 24, backgroundColor: colors.warm },
    welcomePanelWide: { flex: 1, minWidth: 0 },
    welcomePhoto: { flexGrow: 1, minHeight: isMobile ? 84 : 155, padding: spacing.md, alignItems: 'flex-start' },
    welcomeImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
    welcomeBrand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface,
      padding: spacing.sm, paddingRight: spacing.md, borderRadius: borderRadius.md },
    welcomeBrandText: { color: colors.text, fontSize: 18, fontWeight: '800' },
    welcomeCopy: { gap: spacing.xs, padding: isMobile ? spacing.md : spacing.lg },
    welcomeTitle: { fontFamily: displayFont, fontSize: isMobile ? 24 : 30, fontWeight: '700', color: colors.text, letterSpacing: -0.6 },
    welcomeTitleWide: { fontSize: 42, letterSpacing: -1.2 },
    welcomeDescription: { color: colors.textSecondary, fontSize: isMobile ? 14 : 16, lineHeight: isMobile ? 19 : 23 },
    welcomeAccount: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
    welcomeAction: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44,
      paddingHorizontal: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
    welcomeActionText: { color: colors.accent, fontSize: 14, fontWeight: '700' },
    formColumn: { flex: 1, minWidth: 0, width: undefined, borderWidth: 1, borderColor: colors.border,
      borderRadius: 24, backgroundColor: colors.surface, overflow: 'hidden' },
    formViewport: { flex: 1 },
    formViewportContent: { flexGrow: 1, justifyContent: 'center' },
    cardWrapper: { width: '100%', maxWidth: 560 },
    googleButton: {
      minHeight: 48,
      flexDirection: 'row',
      gap: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surface,
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    googleButtonText: {
      ...buttonLabelAlignment,
      color: colors.text,
      fontWeight: '700',
      fontSize: 15,
    },
    googleStatus: { position: 'absolute', top: spacing.md, bottom: 0, left: 0, right: 0, justifyContent: 'center' },
    googleError: { color: colors.textSecondary, textAlign: 'center', fontSize: 13, lineHeight: 17 },
    cardFace: {
      width: '100%',
      borderRadius: isMobile ? 18 : 24,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    cardInner: {
      width: '100%',
    },
    cardFaceWide: { backgroundColor: 'transparent', borderWidth: 0 },
    scrollContent: {
      flexGrow: 1,
      paddingVertical: isMobile ? spacing.lg : 36,
      paddingHorizontal: isMobile ? 12 : 36,
    },
    header: {
      alignItems: 'center',
      marginBottom: isMobile ? spacing.md : spacing.lg,
    },
    stepTrack: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm, width: 104 },
    stepSegment: { height: 4, flex: 1, borderRadius: borderRadius.sm, backgroundColor: colors.borderStrong },
    stepComplete: { backgroundColor: colors.accent },
    title: {
      fontFamily: displayFont,
      fontSize: isMobile ? 30 : 36,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.5,
      textAlign: 'center',
      marginBottom: 6,
    },
    subtitle: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 18,
      maxWidth: 340,
    },
    formContent: {
      width: isMobile ? '96%' : '100%',
      maxWidth: 504,
      alignSelf: 'center',
    },
    fieldsGroup: {
      marginBottom: spacing.sm,
    },
    sectionSubtitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: 10,
    },
    inputGroupLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
      letterSpacing: 0.5,
      marginBottom: 8,
    },
    roleContainer: {
      flexDirection: 'row',
      gap: isMobile ? 6 : 10,
      marginBottom: spacing.xs,
    },
    roleDescription: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginBottom: spacing.md },
    roleCard: {
      flex: 1,
      flexDirection: isMobile ? 'column' : 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 12,
      paddingHorizontal: isMobile ? 6 : 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceLight,

      minWidth: 0, justifyContent: 'center'
    },
    roleCardActive: {
      backgroundColor: colors.primary + '18',
      borderColor: colors.primary,
    },
    roleIconWrap: {
      width: 32,
      height: 32,
      borderRadius: 8,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center',
    },
    roleIconWrapActive: {
      backgroundColor: colors.primary + '25',
    },
    roleLabel: {
      fontSize: isMobile ? 12 : 14,
      fontWeight: '600',
      color: colors.textSecondary,

      textAlign: 'center', flexShrink: 1
    },
    roleLabelActive: {
      color: colors.accent,
      fontWeight: '700',
    },
    inputWrapper: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 50,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      marginBottom: spacing.md,
      position: 'relative',

      minWidth: 0, maxWidth: '100%'
    },
    inputIcon: {
      marginLeft: 14,
    },
    signupEmailError: { color: colors.danger, fontSize: 13, marginBottom: spacing.md },
    inputWithIcon: {
      flex: 1,
      paddingVertical: 13,
      paddingLeft: 10,
      paddingRight: 42,
      fontSize: 15,
      color: colors.text,

      minWidth: 0
    },
    inputWithoutIcon: { paddingLeft: 14, paddingRight: 14 },
    eyeIcon: {
      position: 'absolute',
      right: 14,
      padding: 4,
    },
    row: {
      flexDirection: isMobile ? 'column' : 'row',
    },
    primaryButton: {
      backgroundColor: colors.action,
      paddingVertical: 14,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: spacing.xs,
    },
    buttonInner: {
      maxWidth: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    primaryButtonText: {
      ...buttonLabelAlignment,
      flexShrink: 1,
      color: colors.actionText,
      fontSize: 16,
      fontWeight: '700',
      letterSpacing: -0.2,
    },
    secondaryButton: {
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 14,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryButtonText: {
      ...buttonLabelAlignment,
      flexShrink: 1,
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
    },
    switchModeButton: {
      marginTop: spacing.lg,
      alignItems: 'center',
      paddingVertical: 8,
    },
    resetAction: {
      minHeight: 44,
      justifyContent: 'center',
      alignSelf: 'center',
    },
    forgotAction: {
      alignSelf: 'flex-end',
      marginTop: -spacing.sm,
    },
    switchModeText: {
      fontSize: 14,
      color: colors.textSecondary,

      textAlign: 'center'
    },
    switchModeHighlight: {
      color: colors.accent,
      fontWeight: '700',
    },
  });
