import { BrandIcon } from '../../src/components/BrandIcon';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useState, useMemo } from 'react';
import {
  ActivityIndicator,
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
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  User as UserIcon,
  Tractor,
  ShoppingBag,
  MapPin,
  Phone,
  Warehouse,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react-native';
import useAuth, { signedInHomePath } from '../../src/hooks/useAuth';
import { googleAccountError, useGoogleAccount } from '../../src/hooks/useGoogleAccount';
import { coolifyMinimumPasswordLength, loginCoolifyGoogle, redeemCoolifyGoogleMobile, usesCoolifyAccounts } from '../../src/services/coolifyAccount';
import { coolifyGoogleMobileAvailable, openCoolifyGoogleMobile } from '../../src/services/coolifyGoogleMobile';
import useAppStore from '../../src/store/useAppStore';
import CoolifyGoogleButton from '../../src/components/CoolifyGoogleButton';
import { borderRadius, buttonLabelAlignment, useThemeColors, spacing, typography, shadows } from '../../src/theme/theme';
import { PressableScale } from '../../src/components/PressableScale';
import AtmosphericBackground from '../../src/components/AtmosphericBackground';
import { SessionRestoreNotice } from '../../src/components/SessionRestoreNotice';

const ROLES = [
  { key: 'farmer', label: 'Farmer / Grower', icon: Tractor, description: 'IoT sensors & farm operations' },
  { key: 'customer', label: 'Customer', icon: ShoppingBag, description: 'Direct-from-farm produce market' },
];

export default function AuthScreen() {
  const router = useRouter();
  const { mode } = useLocalSearchParams();
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isMobile = width <= 600;
  const styles = useMemo(() => createStyles(themeColors, isMobile), [themeColors, isMobile]);

  const { login, signup, resetPassword, authInitialized, authRestoreError, retryAuthRestore, user, isAuthenticated } = useAuth();
  const googleAccount = useGoogleAccount();

  const [isLoginState, setIsLoginState] = useState(mode !== 'signup');
  const [signupStep, setSignupStep] = useState(1);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  // Login State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Signup State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [role, setRole] = useState('farmer');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [farmName, setFarmName] = useState('');
  const [farmLocation, setFarmLocation] = useState('');

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const minimumPasswordLength = usesCoolifyAccounts ? coolifyMinimumPasswordLength : 6;

  // Redirect if already authenticated
  useEffect(() => {
    if (authInitialized && isAuthenticated && user) {
      router.replace(signedInHomePath(user.role));
    }
  }, [authInitialized, isAuthenticated, user, router]);

  const showSignup = () => {
    setError('');
    setSignupStep(1);
    setIsLoginState(false);
  };

  const showLogin = () => {
    setError('');
    setResetOpen(false);
    setResetSent(false);
    setIsLoginState(true);
  };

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
    if (googleLoading) return;
    if (!loginEmail.trim() || !loginPassword.trim()) {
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
      if (usesCoolifyAccounts) {
        const authorization = await openCoolifyGoogleMobile(signupRole);
        if (authorization) useAppStore.getState().login(await redeemCoolifyGoogleMobile(authorization));
      } else {
        await googleAccount.signIn(signupRole);
      }
    } catch (err) {
      setError(usesCoolifyAccounts ? err.message || 'Could not sign in with Google.' : googleAccountError(err, 'Could not sign in with Google.'));
    } finally {
      setGoogleLoading(false);
    }
  };

  const canUseGoogleButton = usesCoolifyAccounts ? coolifyGoogleMobileAvailable || Platform.OS === 'web' : googleAccount.configured;
  const renderGoogleButton = () => usesCoolifyAccounts && Platform.OS === 'web' ? (
    <CoolifyGoogleButton mode={isLoginState ? 'signin' : 'signup'}
      onError={error => setError(error.message || 'Could not sign in with Google.')}
      onCredential={async (credential, nonce) => {
        setError('');
        const account = await loginCoolifyGoogle(credential, nonce, isLoginState ? undefined : role);
        useAppStore.getState().login(account);
      }} />
  ) : (
    <PressableScale
      style={styles.googleButton}
      onPress={handleGoogleLogin}
      disabled={loading || googleLoading || !canUseGoogleButton}
      accessibilityRole="button"
      accessibilityState={{ busy: googleLoading, disabled: loading || googleLoading || !canUseGoogleButton }}
    >
      {googleLoading ? <ActivityIndicator color={themeColors.primary} /> : <Text style={styles.googleButtonText}>
        {canUseGoogleButton ? 'Continue with Google' : 'Google sign-in unavailable in this build'}
      </Text>}
    </PressableScale>
  );

  const validateSignup = () => {
    const message = !name.trim() || !email.trim() ? 'Enter your full name and email address.'
      : password.length < minimumPasswordLength ? `Choose a password with at least ${minimumPasswordLength} characters.`
      : password !== confirmPassword ? 'Passwords must match.' : '';
    setError(message);
    return !message;
  };

  const handleSignup = async () => {
    if (loading || googleLoading || !validateSignup()) return;
    try {
      setLoading(true);
      setError('');
      await signup({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        role,
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        city: city.trim() || undefined,
        state: state.trim() || undefined,
        pincode: pincode.trim() || undefined,
        farm_name: role === 'farmer' ? farmName.trim() : undefined,
        farm_location: role === 'farmer' ? farmLocation.trim() : undefined,
      });
    } catch (err) {
      setError(err.message || 'Signup failed');
    } finally {
      setLoading(false);
    }
  };

  if (!authInitialized) {
    return <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
  }

  const renderRoleSpecificFields = () => {
    if (role === 'farmer') {
      return (
        <View style={styles.fieldsGroup}>
          <Text style={styles.sectionSubtitle}>Farm Profile Details</Text>
          <View style={styles.inputWrapper}>
            <Warehouse size={18} color={themeColors.textMuted} style={styles.inputIcon} />
            <TextInput
              style={styles.inputWithIcon}
              placeholder="Farm or Facility Name"
              placeholderTextColor={themeColors.textMuted}
              value={farmName}
              onChangeText={setFarmName}
            />
          </View>

          <View style={styles.inputWrapper}>
            <MapPin size={18} color={themeColors.textMuted} style={styles.inputIcon} />
            <TextInput
              style={styles.inputWithIcon}
              placeholder="Farm Location (e.g. Pune, MH)"
              placeholderTextColor={themeColors.textMuted}
              value={farmLocation}
              onChangeText={setFarmLocation}
            />
          </View>
        </View>
      );
    }
    if (role === 'customer') {
      return (
        <View style={styles.fieldsGroup}>
          <Text style={styles.sectionSubtitle}>Delivery Details</Text>
          <View style={styles.inputWrapper}>
            <MapPin size={18} color={themeColors.textMuted} style={styles.inputIcon} />
            <TextInput
              style={styles.inputWithIcon}
              placeholder="Delivery Street Address"
              placeholderTextColor={themeColors.textMuted}
              value={address}
              onChangeText={setAddress}
            />
          </View>

          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: isMobile ? undefined : 2, flexGrow: isMobile ? 0 : 2, flexShrink: isMobile ? 0 : 1, flexBasis: isMobile ? 'auto' : 0, marginRight: isMobile ? 0 : spacing.sm }]}
              placeholder="City"
              placeholderTextColor={themeColors.textMuted}
              value={city}
              onChangeText={setCity}
            />
            <TextInput
              style={[styles.input, { flex: isMobile ? undefined : 1, flexGrow: isMobile ? 0 : 1, flexShrink: isMobile ? 0 : 1, flexBasis: isMobile ? 'auto' : 0 }]}
              placeholder="State"
              placeholderTextColor={themeColors.textMuted}
              value={state}
              onChangeText={setState}
              maxLength={4}
              autoCapitalize="characters"
            />
          </View>

          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: isMobile ? undefined : 1, flexGrow: isMobile ? 0 : 1, flexShrink: isMobile ? 0 : 1, flexBasis: isMobile ? 'auto' : 0, marginRight: isMobile ? 0 : spacing.sm }]}
              placeholder="Pincode"
              placeholderTextColor={themeColors.textMuted}
              value={pincode}
              onChangeText={setPincode}
              keyboardType="numeric"
              maxLength={6}
            />
            <View style={[styles.inputWrapper, { flex: isMobile ? undefined : 2, flexGrow: isMobile ? 0 : 2, flexShrink: isMobile ? 0 : 1, flexBasis: isMobile ? 'auto' : 0 }]}>
              <Phone size={16} color={themeColors.textMuted} style={styles.inputIcon} />
              <TextInput
                style={styles.inputWithIcon}
                placeholder="Mobile Phone"
                placeholderTextColor={themeColors.textMuted}
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
              />
            </View>
          </View>
        </View>
      );
    }
    return null;
  };

  return (
    <AtmosphericBackground style={{ flex: 1 }}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[styles.centeredContainer, {
            paddingTop: insets.top + (isMobile ? spacing.lg : spacing.xl),
            paddingBottom: insets.bottom + spacing.lg,
          }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.cardWrapper}>
            {isLoginState ? (
            <View style={styles.cardFace}>
            <View style={styles.cardInner}>
              <View style={styles.scrollContent}>
                {/* Logo & Header */}
                <View style={styles.header}>
                  <BrandIcon size={isMobile ? 46 : 52} style={styles.logoBadge} />
                  <Text style={styles.brandTitle}>HYGROW</Text>
                  <Text style={styles.title}>{resetOpen ? 'Reset your password' : 'Sign in to your account'}</Text>
                </View>

                {/* Error Banner */}
                {!!error && isLoginState && (
                  <View style={styles.errorContainer}>
                    <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>
                  </View>
                )}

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
                      autoComplete="email"
                      editable={!resetOpen || !loading}
                      onSubmitEditing={resetOpen ? handleReset : undefined}
                    />
                  </View>

                  {resetOpen ? (
                    <>
                      {resetSent && (
                        <Text style={styles.resetStatus} accessibilityLiveRegion="polite">
                          If a HyGrow account uses this email, you’ll receive a password reset link.
                        </Text>
                      )}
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
                      accessibilityLabel="Password"
                      placeholder="Password"
                      placeholderTextColor={themeColors.textMuted}
                      value={loginPassword}
                      onChangeText={setLoginPassword}
                      secureTextEntry={!showLoginPassword}
                      autoComplete="current-password"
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

                  {!usesCoolifyAccounts && (
                    <Pressable
                      onPress={() => { setError(''); setResetOpen(true); }}
                      disabled={loading || googleLoading}
                      style={[styles.resetAction, styles.forgotAction]}
                      accessibilityRole="button"
                    >
                      <Text style={styles.switchModeHighlight}>Forgot password?</Text>
                    </Pressable>
                  )}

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

                  <Pressable onPress={showSignup} style={styles.switchModeButton} accessibilityRole="button">
                    <Text style={styles.switchModeText}>
                      New to HyGrow? <Text style={styles.switchModeHighlight}>Create an account</Text>
                    </Text>
                  </Pressable>
                  </>
                  )}
                </View>
              </View>
            </View>
          </View>
          ) : (
          <View style={styles.cardFace}>
            <View style={styles.cardInner}>
              <View style={styles.scrollContent}>
                {/* Header */}
                <View style={styles.header}>
                  <BrandIcon size={isMobile ? 46 : 52} style={styles.logoBadge} />
                  <Text style={styles.brandTitle}>HYGROW</Text>
                  <Text style={styles.title}>
                    {signupStep === 1 ? 'Create Account' : 'Complete Setup'}
                  </Text>
                  {!usesCoolifyAccounts && (
                    <Text style={styles.subtitle}>
                      {signupStep === 1 ? 'Step 1 of 2: Basic credentials' : 'Step 2 of 2: Profile settings'}
                    </Text>
                  )}
                </View>

                {/* Error Banner */}
                {!!error && !isLoginState && (
                  <View style={styles.errorContainer}>
                    <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>
                  </View>
                )}

                <View style={styles.formContent}>
                  {signupStep === 1 ? (
                    <>
                      {/* Role Selector */}
                      <Text style={styles.inputGroupLabel}>Choose Your Role</Text>
                      <View style={styles.roleContainer}>
                        {ROLES.map((r) => {
                          const IconComponent = r.icon;
                          const isActive = role === r.key;
                          return (
                            <PressableScale
                              key={r.key}
                              style={[styles.roleCard, isActive && styles.roleCardActive]}
                              onPress={() => setRole(r.key)}
                              activeScale={0.97}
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

                      <View style={styles.inputWrapper}>
                        <UserIcon size={18} color={themeColors.textMuted} style={styles.inputIcon} />
                        <TextInput
                          style={styles.inputWithIcon}
                          placeholder="Full Name"
                          placeholderTextColor={themeColors.textMuted}
                          value={name}
                          onChangeText={setName}
                        />
                      </View>

                      <View style={styles.inputWrapper}>
                        <Mail size={18} color={themeColors.textMuted} style={styles.inputIcon} />
                        <TextInput
                          style={styles.inputWithIcon}
                          placeholder="Email address"
                          placeholderTextColor={themeColors.textMuted}
                          value={email}
                          onChangeText={setEmail}
                          keyboardType="email-address"
                          autoCapitalize="none"
                        />
                      </View>

                      {usesCoolifyAccounts && (
                        <View style={styles.inputWrapper}>
                          <Phone size={18} color={themeColors.textMuted} style={styles.inputIcon} />
                          <TextInput
                            style={styles.inputWithIcon}
                            accessibilityLabel="Phone (optional)"
                            placeholder="Phone (optional)"
                            placeholderTextColor={themeColors.textMuted}
                            value={phone}
                            onChangeText={setPhone}
                            keyboardType="phone-pad"
                            autoComplete="tel"
                            maxLength={30}
                          />
                        </View>
                      )}

                      <View style={styles.row}>
                        <View style={[styles.inputWrapper, { flex: isMobile ? undefined : 1, flexGrow: isMobile ? 0 : 1, flexShrink: isMobile ? 0 : 1, flexBasis: isMobile ? 'auto' : 0, marginRight: isMobile ? 0 : spacing.sm }]}>
                          <Lock size={16} color={themeColors.textMuted} style={styles.inputIcon} />
                          <TextInput
                            style={styles.inputWithIcon}
                            accessibilityLabel="New password"
                            placeholder={`Password (${minimumPasswordLength}+)`}
                            placeholderTextColor={themeColors.textMuted}
                            value={password}
                            onChangeText={setPassword}
                            secureTextEntry={!showSignupPassword}
                            autoComplete="new-password"
                            maxLength={usesCoolifyAccounts ? 128 : undefined}
                          />
                        </View>
                        <View style={[styles.inputWrapper, { flex: 1 }]}>
                          <Lock size={16} color={themeColors.textMuted} style={styles.inputIcon} />
                          <TextInput
                            style={styles.inputWithIcon}
                            accessibilityLabel="Confirm password"
                            placeholder="Confirm"
                            placeholderTextColor={themeColors.textMuted}
                            value={confirmPassword}
                            onChangeText={setConfirmPassword}
                            secureTextEntry={!showSignupPassword}
                            autoComplete="new-password"
                            maxLength={usesCoolifyAccounts ? 128 : undefined}
                          />
                        </View>
                      </View>

                      <PressableScale
                        style={styles.primaryButton}
                        onPress={usesCoolifyAccounts ? handleSignup : () => {
                          if (validateSignup()) setSignupStep(2);
                        }}
                        disabled={loading}
                        accessibilityRole="button"
                        activeScale={0.97}
                      >
                        {loading ? <ActivityIndicator color={themeColors.actionText} /> : (
                          <View style={styles.buttonInner}>
                            <Text style={styles.primaryButtonText}>{usesCoolifyAccounts ? 'Create account' : 'Continue to Step 2'}</Text>
                            <ArrowRight size={16} color="#090D16" />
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
                          activeScale={0.97}
                        >
                          <View style={styles.buttonInner}>
                            <ArrowLeft size={16} color={themeColors.text} />
                            <Text style={styles.secondaryButtonText}>Back</Text>
                          </View>
                        </PressableScale>

                        <PressableScale
                          style={[styles.primaryButton, { flex: 2 }]}
                          onPress={handleSignup}
                          disabled={loading}
                          activeScale={0.97}
                        >
                          {loading ? (
                            <ActivityIndicator color="#090D16" />
                          ) : (
                            <View style={styles.buttonInner}>
                              <Text style={styles.primaryButtonText}>Complete Setup</Text>
                              <CheckCircle2 size={16} color="#090D16" />
                            </View>
                          )}
                        </PressableScale>
                      </View>
                    </>
                  )}

                  {signupStep === 1 && renderGoogleButton()}

                  {/* Switch to Sign In */}
                  {signupStep === 1 && (
                    <Pressable onPress={showLogin} style={styles.switchModeButton} accessibilityRole="button">
                      <Text style={styles.switchModeText}>
                        Already registered? <Text style={styles.switchModeHighlight}>Sign In instead</Text>
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </View>
          </View>
            )}
          </View>
          <Pressable onPress={() => router.replace('/home')} accessibilityRole="button" style={styles.homeLink}>
            <ArrowLeft size={16} color={themeColors.primary} />
            <Text style={styles.homeLinkText}>Back to HyGrow</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </AtmosphericBackground>
  );
}

const createStyles = (colors, isMobile) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: 'transparent',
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
    homeLinkText: { ...buttonLabelAlignment, color: colors.primary, fontWeight: '600', flexShrink: 1 },
    cardWrapper: {
      position: 'relative',
      width: '100%',
      maxWidth: 520,
      borderRadius: isMobile ? 18 : 24,
      ...Platform.select({
        web: { boxShadow: colors.isDarkMode ? '0 16px 44px #0008' : '0 16px 44px #192b2022' },
        default: {
          shadowColor: '#000000',
          shadowOffset: { width: 0, height: 10 },
          shadowOpacity: 0.14,
          shadowRadius: 24,
          elevation: 8,
        },
      }),
    },
    googleButton: {
      minHeight: 48,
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
    scrollContent: {
      flexGrow: 1,
      padding: isMobile ? 22 : 40,
    },
    header: {
      alignItems: 'center',
      marginBottom: isMobile ? spacing.md : spacing.lg,
    },
    logoBadge: {
      borderRadius: 14,
      marginBottom: isMobile ? 8 : 10,
    },
    brandTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 2,
      marginBottom: 4,
    },
    title: {
      fontSize: isMobile ? 25 : 30,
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
    errorContainer: {
      backgroundColor: colors.danger + '15',
      borderWidth: 1,
      borderColor: colors.danger + '35',
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      borderRadius: 12,
      marginBottom: spacing.md,
    },
    errorText: {
      color: colors.danger,
      fontSize: 14,
      fontWeight: '500',
      textAlign: 'center',
    },
    formContent: {
      width: '100%',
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
      textTransform: 'uppercase',
      marginBottom: 8,
    },
    roleContainer: {
      flexDirection: 'row',
      gap: isMobile ? 6 : 10,
      marginBottom: spacing.md,
    },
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
      color: colors.primary,
      fontWeight: '700',
    },
    inputWrapper: {
      flexDirection: 'row',
      alignItems: 'center',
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
    inputWithIcon: {
      flex: 1,
      paddingVertical: 13,
      paddingLeft: 10,
      paddingRight: 42,
      fontSize: 15,
      color: colors.text,

      minWidth: 0
    },
    input: {
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 13,
      fontSize: 15,
      color: colors.text,
      marginBottom: spacing.md,

      minWidth: 0
    },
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
      ...Platform.select({
        web: {
          boxShadow: `0 4px 14px ${colors.primary}40`,
        },
        default: {
          shadowColor: colors.primary,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.3,
          shadowRadius: 10,
          elevation: 5,
        },
      }),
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
      color: colors.adapt('#090D16', colors.actionText),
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
    resetStatus: {
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: spacing.sm,
    },
    switchModeText: {
      fontSize: 14,
      color: colors.textSecondary,

      textAlign: 'center'
    },
    switchModeHighlight: {
      color: colors.primary,
      fontWeight: '700',
    },
  });
