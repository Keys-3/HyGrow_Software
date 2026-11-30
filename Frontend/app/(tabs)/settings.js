import React, { useState, useEffect, useMemo } from 'react';
import { nativeApplicationVersion } from 'expo-application';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  Sliders,
  Cpu,
  Edit3,
  KeyRound,
  ShieldCheck,
  Bell,
  Info,
  Camera,
  HardDrive,
  ExternalLink,
  LifeBuoy,
  LogOut,
  Trash2,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react-native';

import { useThemeColors, spacing, borderRadius, buttonLabelAlignment, typography } from '../../src/theme/theme';
import useAuth from '../../src/hooks/useAuth';
import { googleAccountError, useGoogleAccount } from '../../src/hooks/useGoogleAccount';
import { useDeviceDirectory } from '../../src/store/deviceDirectory';
import CustomAlert from '../../src/components/CustomAlert';
import permissionManager from '../../src/services/permissionManager';

import PressableScale from '../../src/components/PressableScale';
import { SettingsCard, SettingsPage, SettingsRow } from '../../src/components/SettingsLayout';
import SensorCustomization from '../../src/components/SensorCustomization';
import CoolifyGoogleButton from '../../src/components/CoolifyGoogleButton';
import { coolifyMinimumPasswordLength, saveCoolifyPassword, saveCoolifyPasswordWithMobileGoogle, updateCoolifyGoogle, usesCoolifyAccounts } from '../../src/services/coolifyAccount';
import { coolifyGoogleMobileAvailable } from '../../src/services/coolifyGoogleMobile';
import useAppStore from '../../src/store/useAppStore';
import { useNavigationTransition } from '../../src/components/transitions/ScreenTransitionProvider';
import { normalizeSensorPreferences } from '../../src/utils/sensorPreferences';
import appConfig from '../../app.json';

export default function SettingsScreen() {
  const router = useRouter();
  const { section: requestedSection } = useLocalSearchParams();
  const navigateWithTransition = useNavigationTransition();
  const { user, logout, updateProfile } = useAuth();
  const google = useGoogleAccount();
  const themeColors = useThemeColors();
  const pairedDeviceCount = useDeviceDirectory(state => state.uid === user?.id ? state.devices.length : 0);
  const devicesLoading = useDeviceDirectory(state => state.uid === user?.id && state.loading);
  const devicesConfirmed = useDeviceDirectory(state => state.uid === user?.id && state.confirmed);
  const deviceListFailed = useDeviceDirectory(state => state.uid === user?.id && Boolean(state.error));
  const sensorPreferences = useAppStore(state => state.farmerFeatures?.sensors);
  const [permissionFeedback, setPermissionFeedback] = useState('');
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && width >= 1024;
  const compact = width < 720;
  const styles = useMemo(() => createStyles(themeColors, compact, desktop), [themeColors, compact, desktop]);
  const profileActionText = desktop ? themeColors.adapt('#101914', '#FFFFFF') : themeColors.actionText;

  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [showFarmFields, setShowFarmFields] = useState(false);
  const [editForm, setEditForm] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    farm_name: user?.farm_name || '',
    farm_location: user?.farm_location || '',
    farm_size: user?.farm_size || '',
    crops: user?.crops || '',
    experience: user?.experience || '',
    upi_id: user?.upi_id || '',
    address: user?.address || '',
    city: user?.city || '',
    state: user?.state || '',
    pincode: user?.pincode || '',
  });

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [accountFeedback, setAccountFeedback] = useState(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [showCoolifyGoogleLink, setShowCoolifyGoogleLink] = useState(false);
  const [confirmUnlinkGoogle, setConfirmUnlinkGoogle] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const hasPassword = usesCoolifyAccounts ? user?.hasPassword === true : google.hasPassword;
  const googleLinked = usesCoolifyAccounts ? user?.googleLinked === true : google.linked;
  const canVerifyGoogle = usesCoolifyAccounts ? Platform.OS === 'web' : google.configured;
  const minimumPasswordLength = usesCoolifyAccounts ? coolifyMinimumPasswordLength : 6;
  const verifyGoogleForPassword = usesCoolifyAccounts && !hasPassword && googleLinked;
  const verifyPasswordOnMobile = verifyGoogleForPassword && coolifyGoogleMobileAvailable;
  const canOpenPassword = hasPassword || canVerifyGoogle || verifyPasswordOnMobile;
  const passwordConfirmDisabled = isChangingPassword || (verifyPasswordOnMobile && newPassword.length < minimumPasswordLength);

  const [permissions, setPermissions] = useState({
    camera: false,
    storage: false,
    notifications: false,
  });

  useEffect(() => {
    let active = true;
    const checkAll = async () => {
      const status = await permissionManager.checkPermissions();
      if (active) {
        setPermissions(status);
      }
    };
    checkAll();
    return () => {
      active = false;
    };
  }, []);

  const requestCameraPermission = async () => {
    const success = await permissionManager.requestCamera();
    setPermissions((prev) => ({ ...prev, camera: success }));
  };

  const requestStoragePermission = async () => {
    const success = await permissionManager.requestStorage();
    setPermissions((prev) => ({ ...prev, storage: success }));
  };

  const requestNotificationPermission = async () => {
    const success = await permissionManager.requestNotifications();
    setPermissions((prev) => ({ ...prev, notifications: success }));
  };

  const permissionAction = (key, request) => (
    <PressableScale accessibilityRole="button" disabled={permissions[key]}
      style={[styles.grantBtn, permissions[key] && styles.grantBtnSuccess]}
      onPress={async () => {
        await request();
        const status = await permissionManager.checkPermissions();
        setPermissions(status);
        setPermissionFeedback(status[key] ? 'Permission granted.' : 'You can change this permission in your device or browser settings.');
      }}>
      <Text style={[styles.grantBtnText, permissions[key] && styles.grantBtnTextSuccess]}>
        {permissions[key] ? 'Granted' : 'Allow'}
      </Text>
    </PressableScale>
  );

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    setLogoutError(false);
    try {
      await logout();
      setShowLogoutModal(false);
      navigateWithTransition('/home', 'Home', 'section', true);
    } catch {
      setLogoutError(true);
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!user || isSavingProfile) return;
    const name = editForm.name.trim();
    if (!name) {
      setProfileError('Enter your full name.');
      return;
    }
    setProfileError('');
    setIsSavingProfile(true);
    try {
      await updateProfile({ ...editForm, name, phone: editForm.phone.trim() });
      setIsEditingProfile(false);
    } catch (error) {
      setProfileError('Could not save your profile. Try again.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleEditProfileOpen = () => {
    setProfileError('');
    setShowFarmFields(false);
    setEditForm({
      name: user?.name || '',
      phone: user?.phone || '',
      farm_name: user?.farm_name || '',
      farm_location: user?.farm_location || '',
      farm_size: user?.farm_size || '',
      crops: user?.crops || '',
      experience: user?.experience || '',
      upi_id: user?.upi_id || '',
      address: user?.address || '',
      city: user?.city || '',
      state: user?.state || '',
      pincode: user?.pincode || '',
    });
    setIsEditingProfile(true);
  };

  const closePassword = () => {
    setNewPassword('');
    setCurrentPassword('');
    setPasswordError('');
    setShowPasswordModal(false);
  };

  const handleChangePassword = async (proof) => {
    if (isChangingPassword) return;
    if (newPassword.length < minimumPasswordLength || (hasPassword && !currentPassword)) {
      setPasswordError(hasPassword && !currentPassword
        ? 'Enter your current password.'
        : `Choose a password with at least ${minimumPasswordLength} characters.`);
      return;
    }
    setPasswordError('');
    setIsChangingPassword(true);
    try {
      if (usesCoolifyAccounts) {
        const account = verifyPasswordOnMobile
          ? await saveCoolifyPasswordWithMobileGoogle(newPassword)
          : await saveCoolifyPassword(newPassword, proof ?? { currentPassword });
        if (!account) return;
        useAppStore.getState().updateUser(account);
      } else {
        await google.changePassword(currentPassword, newPassword);
      }
      closePassword();
      setAccountFeedback({ text: hasPassword ? 'Password updated.' : 'Password added. You can now sign in with your email and password.' });
    } catch (error) {
      setPasswordError(usesCoolifyAccounts ? error.message : googleAccountError(error, 'The password could not be saved. Try again.'));
    } finally {
      setIsChangingPassword(false);
    }
  };

  const updateGoogleLink = async (unlink, proof) => {
    if (googleBusy) return;
    setConfirmUnlinkGoogle(false);
    setGoogleBusy(true);
    setAccountFeedback(null);
    try {
      if (usesCoolifyAccounts) {
        const account = await updateCoolifyGoogle(proof?.credential, proof?.nonce);
        useAppStore.getState().updateUser(account);
        setShowCoolifyGoogleLink(false);
      } else if (unlink) await google.unlink();
      else if (!(await google.link())) return;
      setAccountFeedback({ text: unlink ? 'Google account unlinked.' : 'Google account linked.' });
    } catch (error) {
      const text = usesCoolifyAccounts ? error.message : googleAccountError(error, 'Google linking could not be changed. Try again.');
      if (text) setAccountFeedback({ text, error: true });
    } finally {
      setGoogleBusy(false);
    }
  };

  const openPassword = () => {
    setAccountFeedback(null);
    if (usesCoolifyAccounts || Platform.OS !== 'web' || hasPassword) {
      setShowPasswordModal(true);
      return;
    }
    try {
      google.openPasswordSetup();
    } catch (error) {
      setAccountFeedback({ text: googleAccountError(error, 'Could not start Google verification.'), error: true });
    }
  };

  const isCustomer = user?.role === 'customer';
  const isFarmer = user?.role === 'farmer';
  const roleLabel = isCustomer ? 'Customer' : 'Farmer';
  const titles = {
    account: 'Account',
    security: 'Sign-in and security',
    permissions: 'Permissions',
    support: 'App and support',
    ...(!isCustomer && { sensors: 'Sensor customization' }),
  };
  const requested = typeof requestedSection === 'string' && Object.hasOwn(titles, requestedSection) ? requestedSection : '';
  const section = requested;
  const openSection = nextSection => {
    if (desktop && nextSection === section) return;
    setPermissionFeedback('');
    router.push({ pathname: '/settings', params: { section: nextSection } });
  };
  const appVersion = (Platform.OS === 'web' ? appConfig.expo.version : nativeApplicationVersion) || 'Unavailable';
  const deviceSummary = pairedDeviceCount > 0
    ? `${pairedDeviceCount} paired ${pairedDeviceCount === 1 ? 'device' : 'devices'}`
    : deviceListFailed ? 'Device list unavailable'
      : devicesLoading || !devicesConfirmed ? 'Loading devices…' : 'No paired devices';
  const initials = user?.name?.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join('') || '?';
  const memberSince = user?.created_at ? new Date(user.created_at).toLocaleDateString() : '';
  const deviceLinks = [
    { icon: Cpu, title: 'Manage devices', description: deviceSummary, testID: 'open-manage-devices', onPress: () => router.push('/manage-devices') },
    { icon: Sliders, title: titles.sensors, section: 'sensors', description: 'Choose which readings you see' },
  ];
  const accountLinks = [
    { icon: ShieldCheck, title: titles.security, section: 'security', description: 'Google, password, and account access' },
    { icon: Bell, title: titles.permissions, section: 'permissions', description: 'Camera, media, and notifications' },
    { icon: LifeBuoy, title: titles.support, section: 'support', description: 'App version and help' },
  ];
  const groups = [
    ...(!isCustomer ? [{ title: 'Devices and sensors', links: deviceLinks }] : []),
    { title: 'Account and app', links: accountLinks },
  ];
  const configuredSensors = Object.values(normalizeSensorPreferences(sensorPreferences));
  const desktopRowDetails = {
    'open-manage-devices': { description: 'View and configure your HyGrow devices', value: deviceSummary },
    sensors: { value: `${configuredSensors.filter(Boolean).length} of ${configuredSensors.length} visible` },
    security: { description: googleLinked ? 'Google linked' : 'Google unlinked', value: hasPassword ? 'Password set' : 'No password set' },
    support: { description: 'Contact support or visit the HyGrow website', value: appVersion === 'Unavailable' ? '' : `Version ${appVersion}` },
  };
  const profileInput = (field, label, options = {}) => (
    <TextInput accessibilityLabel={label} value={editForm[field]} style={styles.inlineProfileInput}
      onChangeText={value => setEditForm(form => ({ ...form, [field]: value }))}
      editable={!isSavingProfile} placeholderTextColor={themeColors.textMuted} {...options} />
  );

  const accountActions = section === 'account' && (
    <View style={styles.profileActions}>
      {isEditingProfile ? (
        <>
          <PressableScale accessibilityRole="button" style={[styles.profileSaveButton, styles.profileCancelButton]} disabled={isSavingProfile}
            onPress={() => { setIsEditingProfile(false); setProfileError(''); }}>
            <Text style={styles.profileCancelText}>Cancel</Text>
          </PressableScale>
          <PressableScale accessibilityRole="button" style={styles.profileSaveButton} disabled={isSavingProfile}
            onPress={handleSaveProfile}>
            <Text style={styles.manageButtonText}>{isSavingProfile ? 'Saving…' : 'Save changes'}</Text>
          </PressableScale>
        </>
      ) : (
        <PressableScale accessibilityRole="button" style={styles.profileSaveButton} onPress={handleEditProfileOpen}>
          <Edit3 size={15} color={profileActionText} />
          <Text style={styles.manageButtonText}>Edit profile</Text>
        </PressableScale>
      )}
    </View>

  );

  const mobileOverview = !section && (
        <View style={styles.settingsOverview} testID="settings-overview">
          <PressableScale activeScale={0.995} onPress={() => openSection('account')} accessibilityRole="button"
            accessibilityLabel="Account" style={styles.overviewAccount}>
            <View style={styles.overviewAvatar}>
              <Text style={styles.overviewAvatarText}>{initials}</Text>
            </View>
            <View style={styles.overviewIdentity}>
              <Text style={styles.overviewName}>{user?.name || 'Your account'}</Text>
              <Text style={styles.overviewRole}>{roleLabel}</Text>
            </View>
            <Text style={styles.overviewAccountLink}>View account</Text>
            <ChevronRight size={17} color={themeColors.primary} />
          </PressableScale>

          <View style={styles.overviewGroups}>
            {groups.map(group => (
              <View style={styles.overviewGroup} key={group.title}>
                <Text role="heading" aria-level={2} style={styles.groupTitle}>{group.title}</Text>
                <SettingsCard>
                  {group.links.map(({ section: destination, onPress, ...link }, index) => (
                    <SettingsRow key={link.title} {...link} first={index === 0} onPress={onPress ?? (() => openSection(destination))} />
                  ))}
                </SettingsCard>
              </View>
            ))}
          </View>
        </View>
  );

  const desktopOverview = desktop && !section && (
    <View testID="settings-desktop-overview" style={styles.desktopOverview}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Account" onPress={() => openSection('account')}
        activeScale={0.995} style={[styles.overviewAccount, styles.desktopProfile]}>
        <View style={[styles.overviewAvatar, styles.desktopProfileAvatar]}>
          <Text style={styles.overviewAvatarText}>{initials}</Text>
        </View>
        <View style={styles.overviewIdentity}>
          <Text numberOfLines={1} style={styles.desktopProfileName}>{user?.name || 'Your account'}</Text>
          {user?.email && <Text numberOfLines={1} style={styles.overviewRole}>{user.email}</Text>}
        </View>
        <Text style={styles.desktopRole}>{roleLabel}</Text>
        <Text style={styles.overviewAction}>View account</Text>
        <ChevronRight size={18} color={themeColors.primary} />
      </PressableScale>
      {groups.map(group => (
        <View style={styles.desktopGroup} key={group.title}>
          <Text role="heading" aria-level={2} style={styles.desktopGroupHeading}>{group.title}</Text>
          <SettingsCard style={styles.desktopGroupCard}>
            {group.links.map(({ section: destination, onPress, description, ...link }, index) => {
              const rowDetails = desktopRowDetails[destination || link.testID];
              return <SettingsRow key={link.title} {...link} first={index === 0} style={styles.desktopOverviewRow}
                description={rowDetails?.description || description} onPress={onPress ?? (() => openSection(destination))}>
                {rowDetails?.value && <Text style={styles.desktopRowValue}>{rowDetails.value}</Text>}
              </SettingsRow>;
            })}
          </SettingsCard>
        </View>
      ))}
    </View>
  );

  const accountProfile = <>
    <SettingsRow first title="Full name" stacked={(desktop || compact) && isEditingProfile} description={isEditingProfile ? undefined : user?.name || 'Not set'}>
      {isEditingProfile && profileInput('name', 'Full name', { autoComplete: 'name' })}
    </SettingsRow>
    <SettingsRow title="Phone" stacked={(desktop || compact) && isEditingProfile} description={isEditingProfile ? undefined : user?.phone || 'Not set'}>
      {isEditingProfile && profileInput('phone', 'Phone', { keyboardType: 'phone-pad', autoComplete: 'tel' })}
    </SettingsRow>
  </>;
  const accountInformation = <>
    <SettingsRow first={desktop} title="Email" description={user?.email || 'Unavailable'} />
    <SettingsRow title="Role" description={roleLabel} />
    <SettingsRow title="Member since" description={memberSince || 'Unavailable'} />
    <SettingsRow title="Account ID" stacked={desktop || compact}>
      <Text selectable style={styles.accountId}>{user?.id || 'Unavailable'}</Text>
    </SettingsRow>
  </>;
  const farmFields = isEditingProfile && isFarmer && !usesCoolifyAccounts && <>
    <SettingsRow title={showFarmFields ? 'Hide farm details' : 'Edit farm details'}
      onPress={() => setShowFarmFields(visible => !visible)} />
    {showFarmFields && [
      ['farm_name', 'Farm name'], ['farm_location', 'Farm location'], ['farm_size', 'Size (acres)', 'numeric'],
      ['experience', 'Experience (years)', 'numeric'], ['crops', 'Crops'],
    ].map(([field, label, keyboardType]) => (
      <SettingsRow key={field} title={label} stacked={desktop || compact}>
        {profileInput(field, label, { keyboardType })}
      </SettingsRow>
    ))}
  </>;
  const profileFeedback = profileError && <Text accessibilityRole="alert" style={styles.profileError}>{profileError}</Text>;

  const details = <>
      {section === 'account' && (desktop ? (
        <View testID="account-details" style={styles.desktopAccountDetails}>
          <SettingsCard>
            <Text role="heading" aria-level={3} style={styles.accountCardHeading}>Profile</Text>
            {profileFeedback}
            {accountProfile}
            {farmFields}
          </SettingsCard>
          <SettingsCard>
            <Text role="heading" aria-level={3} style={styles.accountCardHeading}>Account information</Text>
            {accountInformation}
          </SettingsCard>
        </View>
      ) : (
        <SettingsCard testID="account-details">
          {profileFeedback}
          {accountProfile}
          {accountInformation}
          {farmFields}
        </SettingsCard>
      ))}

      {section === 'security' && (
        <View style={styles.overview}>
          <SettingsCard>
            <SettingsRow first icon={ShieldCheck} title="Google"
              description={googleLinked ? (hasPassword ? 'Linked' : 'Linked · Set a password to unlink') : canVerifyGoogle ? 'Unlinked' : 'Link Google on the HyGrow website'}>
              <PressableScale accessibilityRole="button" style={styles.grantBtn}
                disabled={googleBusy || (googleLinked ? !hasPassword : !canVerifyGoogle)}
                onPress={() => {
                  if (googleLinked) setConfirmUnlinkGoogle(true);
                  else if (usesCoolifyAccounts) setShowCoolifyGoogleLink(value => !value);
                  else void updateGoogleLink(false);
                }}>
                <Text style={styles.grantBtnText}>{googleBusy ? 'Please wait…' : googleLinked ? 'Unlink Google' : showCoolifyGoogleLink ? 'Cancel' : 'Link Google'}</Text>
              </PressableScale>
            </SettingsRow>
            {showCoolifyGoogleLink && !googleLinked && <View style={styles.googleVerification}>
              <CoolifyGoogleButton onError={error => setAccountFeedback({ text: error.message, error: true })}
                onCredential={(credential, nonce) => updateGoogleLink(false, { credential, nonce })} />
            </View>}
            <SettingsRow icon={KeyRound} title={hasPassword ? 'Change password' : 'Set a password'}
              description={verifyGoogleForPassword ? (canOpenPassword ? 'Confirm your Google account to continue' : 'Set your password on the HyGrow website') : undefined}
              onPress={googleBusy || !canOpenPassword ? undefined : openPassword} />
          </SettingsCard>
          {accountFeedback && <Text accessibilityLiveRegion="polite" accessibilityRole={accountFeedback.error ? 'alert' : undefined}
            style={[styles.overviewRole, accountFeedback.error && { color: themeColors.danger }]}>{accountFeedback.text}</Text>}
          <SettingsCard>
            <SettingsRow first icon={Trash2} title="Request account deletion" description="Contact support to delete your data"
              onPress={() => router.push('/contact-team')} />
          </SettingsCard>
        </View>
      )}

      {section === 'permissions' && (
        <SettingsCard>
          <SettingsRow first icon={Camera} title="Camera" description={Platform.OS === 'web' ? 'Granted by your browser when used' : 'Capture crop photos'}>
            {Platform.OS !== 'web' && permissionAction('camera', requestCameraPermission)}
          </SettingsRow>
          <SettingsRow icon={HardDrive} title="Media storage" description={Platform.OS === 'web' ? 'Choose a file when you upload' : 'Select photos from your library'}>
            {Platform.OS !== 'web' && permissionAction('storage', requestStoragePermission)}
          </SettingsRow>
          <SettingsRow icon={Bell} title="Notifications" description="Telemetry notifications and critical sensor alerts">
            {permissionAction('notifications', requestNotificationPermission)}
          </SettingsRow>
          {permissionFeedback && <Text role="status" style={styles.permissionFeedback}>{permissionFeedback}</Text>}
        </SettingsCard>
      )}

      {section === 'support' && (
        <SettingsCard>
          <SettingsRow first icon={Info} title="App version" description={appVersion} />
          <SettingsRow icon={LifeBuoy} title="Contact support" onPress={() => router.push('/contact-team')} />
          <SettingsRow icon={ExternalLink} title="HyGrow website" onPress={() => router.push('/home')} />
        </SettingsCard>
      )}

      {section === 'sensors' && <SensorCustomization />}
  </>;

  return (
    <SettingsPage key={desktop ? 'desktop' : section} title={desktop ? 'Settings' : titles[section] || 'Settings'}
      testID="settings-page" actions={desktop ? undefined : accountActions}
      contentContainerStyle={desktop ? styles.desktopPage : undefined}
      onBack={!desktop && section ? () => router.canGoBack() ? router.back() : router.replace('/settings') : undefined}>
      {desktopOverview}
      {desktop && !!section && <View style={styles.desktopWorkspace}>
        <View role="navigation" accessibilityLabel="Settings sections" testID="settings-section-nav" style={styles.desktopNav}>
          <PressableScale accessibilityRole="button" accessibilityLabel="Settings overview" activeScale={0.99}
            onPress={() => router.push('/settings')} style={styles.desktopOverviewLink}>
            <ArrowLeft size={16} color={themeColors.primary} />
            <Text style={styles.overviewAction}>Overview</Text>
          </PressableScale>
          <PressableScale accessibilityRole="button" accessibilityLabel="Account" accessibilityState={{ selected: section === 'account' }}
            activeScale={0.99} onPress={() => openSection('account')}
            style={[styles.desktopAccount, section === 'account' && styles.desktopSelected]}>
            <View style={[styles.overviewAvatar, section === 'account' && styles.selectedAvatar]}>
              <Text style={styles.overviewAvatarText}>{initials}</Text>
            </View>
            <View style={styles.overviewIdentity}>
              <Text style={styles.overviewName}>{user?.name || 'Your account'}</Text>
              <Text style={styles.overviewRole}>Account · {roleLabel}</Text>
            </View>
            <ChevronRight size={16} color={themeColors.primary} />
          </PressableScale>
          {groups.map(group => <View style={styles.desktopNavGroup} key={group.title}>
            <Text style={styles.desktopGroupTitle}>{group.title}</Text>
            {group.links.map(({ icon: Icon, title, section: destination, description, testID, onPress }) => {
              const selected = section === destination;
              return <PressableScale key={title} testID={testID} accessibilityRole="button" accessibilityLabel={title}
                accessibilityState={{ selected }} activeScale={0.99} onPress={onPress ?? (() => openSection(destination))}
                style={[styles.desktopNavLink, selected && styles.desktopSelected]}>
                <Icon size={18} color={selected ? themeColors.primary : themeColors.textSecondary} strokeWidth={1.8} />
                <View style={styles.overviewIdentity}>
                  <Text style={[styles.desktopLinkTitle, selected && styles.desktopLinkSelected]}>{title}</Text>
                  {testID && <Text style={styles.overviewRole}>{description}</Text>}
                </View>
                {(!destination || selected) && <ChevronRight size={15} color={themeColors.primary} />}
              </PressableScale>;
            })}
          </View>)}
        </View>
        <View style={styles.desktopDetails} testID="settings-section-panel">
          <View style={styles.desktopDetailsHeading}>
            <Text role="heading" aria-level={2} style={styles.desktopTitle}>{titles[section]}</Text>
            {accountActions}
          </View>
          {details}
        </View>
      </View>}
      {!desktop && <>{mobileOverview}{details}</>}
      {!section && <PressableScale testID="settings-sign-out" accessibilityRole="button" style={styles.signOutFooter}
        onPress={() => { setLogoutError(false); setShowLogoutModal(true); }}>
        <LogOut size={17} color={themeColors.textSecondary} />
        <Text style={styles.signOutLabel}>Sign out</Text>
      </PressableScale>}

      {/* Logout Confirmation Modal */}
      <Modal
        visible={showLogoutModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLogoutModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Sign Out</Text>
            <Text style={styles.modalMessage}>
              Are you sure you want to sign out of your active HyGrow session?
            </Text>
            {logoutError && (
              <Text accessibilityRole="alert" style={[styles.modalMessage, { color: themeColors.danger }]}>
                Could not sign out. Try again.
              </Text>
            )}
            <View style={styles.modalActions}>
              <PressableScale
                accessibilityRole="button"
                style={styles.modalBtnCancel}
                onPress={() => setShowLogoutModal(false)}
                disabled={isLoggingOut}
              >
                <Text style={styles.modalBtnCancelText}>Cancel</Text>
              </PressableScale>
              <PressableScale
                accessibilityRole="button"
                style={styles.modalBtnConfirm}
                onPress={handleConfirmLogout}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? (
                  <ActivityIndicator size="small" color={themeColors.adapt('#FFFFFF', themeColors.text)} />
                ) : (
                  <Text style={styles.modalBtnConfirmText}>Sign Out</Text>
                )}
              </PressableScale>
            </View>
          </View>
        </View>
      </Modal>

      {/* Password Change Modal */}
      <Modal
        visible={showPasswordModal}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!isChangingPassword) closePassword(); }}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalContent} accessibilityViewIsModal>
            <Text style={styles.modalTitle}>{hasPassword ? 'Change password' : 'Set a password'}</Text>
            {hasPassword ? (
              <TextInput style={styles.modalInput} value={currentPassword} onChangeText={setCurrentPassword}
                accessibilityLabel="Current password" placeholder="Current password" placeholderTextColor={themeColors.textMuted}
                autoComplete="current-password" secureTextEntry />
            ) : <Text style={styles.modalMessage}>{verifyGoogleForPassword
              ? `Enter at least ${minimumPasswordLength} characters, then confirm with Google.` : 'Confirm your Google sign-in to add a password.'}</Text>}
            <TextInput
              style={styles.modalInput}
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              accessibilityLabel="New password"
              autoComplete="new-password"
              placeholder="New password"
              placeholderTextColor={themeColors.textMuted}
              maxLength={usesCoolifyAccounts ? 128 : undefined}
              editable={!isChangingPassword}
            />
            {passwordError ? <Text accessibilityRole="alert" style={{ color: themeColors.danger }}>{passwordError}</Text> : null}
            {verifyGoogleForPassword && !verifyPasswordOnMobile && (isChangingPassword
              ? <ActivityIndicator color={themeColors.primary} accessibilityLabel="Saving password" />
              : newPassword.length >= minimumPasswordLength && <CoolifyGoogleButton
                onError={error => setPasswordError(error.message)}
                onCredential={(credential, nonce) => handleChangePassword({ credential, nonce })} />)}
            <View style={styles.modalActions}>
              <PressableScale
                style={styles.modalBtnCancel}
                onPress={closePassword}
                disabled={isChangingPassword}
                accessibilityRole="button"
              >
                <Text style={styles.modalBtnCancelText}>Cancel</Text>
              </PressableScale>
              {(!verifyGoogleForPassword || verifyPasswordOnMobile) && <PressableScale
                style={[styles.modalBtnConfirm, styles.passwordConfirm, verifyPasswordOnMobile && styles.googleConfirm,
                  passwordConfirmDisabled && styles.modalBtnDisabled]}
                onPress={() => handleChangePassword()}
                accessibilityRole="button"
                disabled={passwordConfirmDisabled}
              >
                {isChangingPassword ? (
                  <ActivityIndicator size="small" color={themeColors.adapt('#101914', '#FFFFFF')} />
                ) : (
                  <Text style={[styles.modalBtnConfirmText, styles.passwordConfirmText]}>{verifyPasswordOnMobile ? 'Confirm with Google' : 'Save password'}</Text>
                )}
              </PressableScale>}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <CustomAlert
        visible={confirmUnlinkGoogle}
        title="Unlink Google?"
        message="You’ll still be able to sign in with your email and password."
        onDismiss={() => setConfirmUnlinkGoogle(false)}
        buttons={[{ text: 'Cancel', style: 'cancel' }, { text: 'Unlink', style: 'destructive', onPress: () => updateGoogleLink(true) }]}
      />
    </SettingsPage>
  );
}

const createStyles = (theme, compact, desktop) =>
  StyleSheet.create({
    desktopPage: { maxWidth: 1096, paddingTop: 40 },
    desktopOverview: { gap: spacing.xl },
    desktopProfile: { minHeight: 104, paddingHorizontal: spacing.lg, gap: spacing.md },
    desktopProfileAvatar: { width: 54, height: 54 },
    desktopProfileName: { ...typography.h2, color: theme.text },
    desktopRole: {
      ...typography.bodySmall, fontWeight: '600', color: theme.primary, backgroundColor: theme.activeTint,
      paddingHorizontal: 12, paddingVertical: 6, borderRadius: borderRadius.full,
    },
    overviewAction: { ...typography.body, fontWeight: '700', color: theme.primary },
    desktopGroup: {
      gap: 12,
      paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: theme.border,
    },
    desktopGroupHeading: { ...typography.h2, color: theme.text },
    desktopGroupCard: { marginLeft: spacing.lg },
    desktopOverviewRow: { minHeight: 76, paddingHorizontal: spacing.lg },
    desktopRowValue: { ...typography.bodySmall, color: theme.textSecondary, textAlign: 'right', maxWidth: 152 },
    signOutFooter: {
      alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
      minHeight: 44, marginTop: spacing.lg, paddingHorizontal: spacing.md, borderRadius: borderRadius.md,
      borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface,
    },
    signOutLabel: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.text, fontWeight: '600' },
    desktopWorkspace: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
    desktopNav: {
      width: 288, gap: spacing.md, padding: 12, backgroundColor: theme.surface,
      borderColor: theme.border, borderWidth: 1, borderRadius: borderRadius.xl,
    },
    desktopAccount: { minHeight: 70, padding: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: borderRadius.lg },
    desktopOverviewLink: { minHeight: 44, paddingHorizontal: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: borderRadius.md },
    selectedAvatar: { backgroundColor: theme.surface },
    desktopNavGroup: { gap: spacing.xs },
    desktopGroupTitle: { ...typography.caption, fontWeight: '700', color: theme.textSecondary, paddingHorizontal: spacing.sm, marginBottom: spacing.xs },
    desktopNavLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, borderRadius: borderRadius.md },
    desktopSelected: { backgroundColor: theme.activeTint },
    desktopLinkTitle: { ...typography.body, fontWeight: '600', color: theme.text },
    desktopLinkSelected: { color: theme.primary },
    desktopDetails: { flex: 1, minWidth: 0, gap: spacing.md },
    desktopAccountDetails: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: spacing.md, alignItems: 'start' },
    accountCardHeading: { ...typography.h3, color: theme.text, paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs },
    desktopDetailsHeading: { minHeight: 44, paddingHorizontal: spacing.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
    desktopTitle: { ...typography.h1, color: theme.text, flexShrink: 1 },
    overview: { gap: spacing.md },
    settingsOverview: { gap: spacing.lg },
    overviewGroups: { flexDirection: compact ? 'column' : 'row', alignItems: 'stretch', gap: spacing.lg },
    overviewGroup: { flex: compact ? undefined : 1, minWidth: 0, gap: spacing.sm },
    groupTitle: { ...typography.h3, color: theme.text, paddingLeft: spacing.xs },
    googleVerification: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
    overviewAccount: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 84,
      paddingHorizontal: spacing.md, paddingVertical: spacing.md, borderRadius: borderRadius.xl,
      borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface,
    },
    overviewAvatar: {
      width: 48, height: 48, borderRadius: borderRadius.full, backgroundColor: theme.activeTint,
      alignItems: 'center', justifyContent: 'center',
    },
    overviewAvatarText: { ...typography.h3, color: theme.primary },
    overviewIdentity: { flex: 1, minWidth: 0, gap: spacing.xs },
    overviewName: { ...typography.h3, color: theme.text },
    overviewRole: { ...typography.bodySmall, color: theme.textSecondary },
    overviewAccountLink: { ...typography.bodySmall, color: theme.primary, fontWeight: '600', flexShrink: 1 },
    manageButtonText: { ...typography.bodySmall, ...buttonLabelAlignment, color: desktop ? theme.adapt('#101914', '#FFFFFF') : theme.actionText, fontWeight: '700' },
    profileActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
    profileSaveButton: {
      flexDirection: 'row', gap: spacing.sm, minHeight: 44, borderRadius: borderRadius.md, backgroundColor: desktop ? theme.primary : theme.action,
      paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center',
    },
    profileCancelButton: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
    profileCancelText: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.text, fontWeight: '600' },
    inlineProfileInput: {
      width: compact || desktop ? '100%' : '55%', minWidth: 0, minHeight: 44, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm,
      ...typography.body, color: theme.text, borderWidth: 1, borderColor: theme.border,
      borderRadius: borderRadius.md, backgroundColor: theme.surface,
    },
    profileError: { ...typography.bodySmall, color: theme.danger, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
    accountId: { ...typography.bodySmall, color: theme.textSecondary, flexShrink: 1, minWidth: 0, textAlign: compact || desktop ? 'left' : 'right' },
    permissionFeedback: {
      ...typography.bodySmall, color: theme.textSecondary,
      paddingHorizontal: spacing.md, paddingBottom: spacing.md,
    },
    grantBtn: {
      backgroundColor: theme.surfaceLight,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: theme.border,
      minWidth: 74,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    grantBtnSuccess: {
      backgroundColor: theme.success + '15',
      borderColor: theme.success + '30',
    },
    grantBtnText: {
      ...buttonLabelAlignment,
      fontSize: 12,
      fontWeight: '700',
      color: theme.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    grantBtnTextSuccess: {
      color: theme.success,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: compact ? spacing.md : spacing.lg,
    },
    modalContent: {
      backgroundColor: theme.cardBackground,
      borderRadius: borderRadius.xl,
      padding: spacing.lg,
      width: '100%',
      maxWidth: 400,
      borderWidth: 1,
      borderColor: theme.border,
      ...Platform.select({
        web: {
          boxShadow: '0 8px 30px rgba(0, 0, 0, 0.15)',
        },
      }),
    },
    modalTitle: {
      ...typography.h3,
      color: theme.text,
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    modalMessage: {
      ...typography.bodySmall,
      color: theme.textSecondary,
      marginBottom: spacing.lg,
      lineHeight: 18,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    modalInput: {
      backgroundColor: theme.surfaceLight,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: borderRadius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 15,
      marginBottom: spacing.lg,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    modalActions: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    modalBtnCancel: {
      flex: 1,
      minWidth: 0,
      minHeight: 48,
      backgroundColor: theme.surfaceLight,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: borderRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalBtnCancelText: {
      ...typography.bodySmall,
      ...buttonLabelAlignment,
      color: theme.text,
      fontWeight: '600',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    modalBtnConfirm: {
      flex: 1,
      minWidth: 0,
      minHeight: 48,
      backgroundColor: theme.danger,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: borderRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    passwordConfirm: { backgroundColor: theme.primary },
    googleConfirm: { flex: 1.5 },
    modalBtnDisabled: { opacity: 0.55 },
    modalBtnConfirmText: {
      ...typography.bodySmall,
      ...buttonLabelAlignment,
      color: theme.adapt('#FFFFFF', theme.text),
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    passwordConfirmText: { color: theme.adapt('#101914', '#FFFFFF') },
  });
