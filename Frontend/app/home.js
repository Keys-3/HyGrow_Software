import React, { useCallback, useEffect, useLayoutEffect, useState, useRef, useMemo } from 'react';
import { Animated,
  AppState,
  Easing,
  KeyboardAvoidingView,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Image,
  PanResponder,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Stack, useIsFocused } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import {
  Droplets,
  Radio,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  Send,
  CheckCircle2,
  ArrowRight,
  Bot,
} from 'lucide-react-native';

import { sendContactMessage } from '../src/services/contactMessages';
import { PressableScale } from '../src/components/PressableScale';
import { HeroBotanicalVisual } from '../src/components/HeroBotanicalVisual';
import { useThemeColors, buttonLabelAlignment } from '../src/theme/theme';
import useAuth from '../src/hooks/useAuth';
import { PublicHeader } from '../src/components/public/PublicHeader';
import { PublicFooter } from '../src/components/public/PublicFooter';
import { useNavigationTransition } from '../src/components/transitions/ScreenTransitionProvider';

const productFeatures = {
  telemetry: { title: 'Sensor readings and crop logs', description: 'Check pH, temperature, and other readings from your station. Open Plant Logs to follow changes over time.' },
  ai: { title: 'Leaf checks and yield estimates', description: 'Use a leaf photo for an assisted health check, or enter growing conditions for a yield estimate.' },
  market: { title: 'Grower listings and orders', description: 'Find available produce, contact growers, and track your orders from your HyGrow account.' },
};

const GALLERY_PHOTOS = [
  { source: require('../assets/images/slide1.jpg'), caption: 'Indoor growing racks under LED lights' },
  { source: require('../assets/images/slide2.jpg'), caption: 'Tomatoes and leafy greens growing side by side' },
  { source: require('../assets/images/slide3.jpg'), caption: 'Greenhouse growing channels with sensor displays' },
  { source: require('../assets/crops/lettuce.jpg'), caption: 'Lettuce growing in hydroponic channels' },
  { source: require('../assets/crops/strawberry.jpg'), caption: 'Strawberries ripening above a growing channel' },
];
const GALLERY_INTERVAL = 5000;

function HydroponicsGallery({ loadImages, inView, styles, themeColors }) {
  const focused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const [appActive, setAppActive] = useState(() => !AppState.currentState || AppState.currentState === 'active');
  const [hovering, setHovering] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const [swiping, setSwiping] = useState(false);
  const [frameWidth, setFrameWidth] = useState(0);
  const [slide, setSlide] = useState({ index: 1, from: null, direction: 1 });
  const [progress] = useState(() => new Animated.Value(1));
  const playing = focused && appActive && inView && !hovering && !keyboardFocused && !swiping && !reducedMotion;

  const advancePhoto = useCallback((direction) => {
    setSlide(({ index }) => ({
      index: (index + direction + GALLERY_PHOTOS.length) % GALLERY_PHOTOS.length,
      from: index,
      direction,
    }));
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => advancePhoto(1), GALLERY_INTERVAL);
    return () => clearTimeout(timer);
  }, [advancePhoto, playing, slide.index]);

  useLayoutEffect(() => {
    if (slide.from === null || reducedMotion) return;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 340,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reducedMotion, slide]);

  const swipeHandlers = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.4,
    onPanResponderGrant: () => setSwiping(true),
    onPanResponderRelease: (_, { dx }) => {
      setSwiping(false);
      if (Math.abs(dx) >= 40) advancePhoto(dx < 0 ? 1 : -1);
    },
    onPanResponderTerminate: () => setSwiping(false),
  }).panHandlers, [advancePhoto]);

  const offset = frameWidth * slide.direction;
  return (
    <View
      style={styles.carouselContainer}
      testID="hydroponics-gallery"
      {...(Platform.OS === 'web' && {
        onMouseEnter: () => setHovering(window.matchMedia('(any-hover: hover)').matches),
        onMouseLeave: () => setHovering(false),
        onFocus: event => setKeyboardFocused(event.target.matches(':focus-visible')),
        onBlur: () => setKeyboardFocused(false),
      })}
    >
      <View
        style={styles.carouselImageFrame}
        testID="gallery-photo-frame"
        onLayout={({ nativeEvent }) => setFrameWidth(nativeEvent.layout.width)}
        {...swipeHandlers}
      >
        {loadImages && GALLERY_PHOTOS.map(({ source, caption }, index) => {
          const current = index === slide.index;
          const outgoing = !reducedMotion && index === slide.from;
          const animated = !reducedMotion && slide.from !== null && (current || outgoing);
          return (
            <Animated.View
              key={caption}
              pointerEvents="none"
              aria-hidden={!current}
              accessibilityElementsHidden={!current}
              importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}
              style={[StyleSheet.absoluteFill, { opacity: current || outgoing ? 1 : 0 }, animated && {
                transform: [{ translateX: progress.interpolate({
                  inputRange: [0, 1], outputRange: current ? [offset, 0] : [0, -offset],
                }) }],
              }]}
            >
              <Image
                source={source}
                style={styles.carouselPhoto}
                resizeMode="cover"
                fadeDuration={0}
                accessibilityLabel={caption}
              />
            </Animated.View>
          );
        })}
      </View>
      <Text style={styles.carouselCaption} testID="gallery-caption" accessibilityLiveRegion={playing ? 'off' : 'polite'}>
        {GALLERY_PHOTOS[slide.index].caption}
      </Text>
      <View style={styles.carouselControls} testID="gallery-controls">
        <PressableScale style={styles.controlBtn} onPress={() => advancePhoto(-1)} accessibilityRole="button" accessibilityLabel="Previous photo">
          <ChevronLeft size={21} color={themeColors.text} />
        </PressableScale>
        <View style={styles.dotsWrap}>
          {GALLERY_PHOTOS.map(({ caption }, index) => (
            <PressableScale
              key={caption}
              style={styles.dotTarget}
              onPress={() => setSlide(current => current.index === index ? current : {
                index, from: current.index, direction: index > current.index ? 1 : -1,
              })}
              accessibilityRole="button"
              accessibilityLabel={`Photo ${index + 1}: ${caption}`}
              {...(Platform.OS === 'web' ? { 'aria-pressed': slide.index === index }
                : { accessibilityState: { selected: slide.index === index } })}
            >
              <View style={[styles.dot, slide.index === index && styles.activeDot]} />
            </PressableScale>
          ))}
        </View>
        <PressableScale style={styles.controlBtn} onPress={() => advancePhoto(1)} accessibilityRole="button" accessibilityLabel="Next photo">
          <ChevronRight size={21} color={themeColors.text} />
        </PressableScale>
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const navigateWithTransition = useNavigationTransition();
  const { user, isAuthenticated } = useAuth();
  const carouselLayout = useRef(null);
  const pageScrollTop = useRef(0);
  const themeColors = useThemeColors();
  const { width: screenWidth, height: windowHeight } = useWindowDimensions();
  const isDesktop = screenWidth >= 960;
  const styles = useMemo(() => createStyles(themeColors, screenWidth), [themeColors, screenWidth]);
  const heroBackgroundColors = themeColors.isDarkMode
    ? themeColors.globalBackground
    : [themeColors.secondary, themeColors.secondaryLight];

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [galleryVisibility, setGalleryVisibility] = useState({ loaded: false, inView: false });
  const [contentHeight, setContentHeight] = useState(0);

  // Interactive Product Architecture Tab
  const [activeProductTab, setActiveProductTab] = useState('telemetry');

  const updateGalleryVisibility = (height = contentHeight || windowHeight) => {
    if (!carouselLayout.current) return;
    const { y, height: galleryHeight } = carouselLayout.current;
    const top = pageScrollTop.current;
    const bottom = top + height;
    const inView = Math.min(bottom, y + galleryHeight) - Math.max(top, y) >= 160;
    setGalleryVisibility(previous => {
      const loaded = previous.loaded || (y <= bottom + 200 && y + galleryHeight >= top);
      return previous.loaded === loaded && previous.inView === inView ? previous : { loaded, inView };
    });
  };

  const handlePageScroll = ({ nativeEvent }) => {
    pageScrollTop.current = nativeEvent.contentOffset.y;
    updateGalleryVisibility(nativeEvent.layoutMeasurement?.height);
  };

  const handleCarouselLayout = ({ nativeEvent }) => {
    carouselLayout.current = nativeEvent.layout;
    updateGalleryVisibility();
  };

  const handleSendFeedback = async () => {
    setSuccessMessage('');
    setFormError('');
    if (!name.trim() || !email.trim() || !message.trim()) {
      setFormError('Enter your name, email address, and message.');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      setFormError('Enter a valid email address.');
      return;
    }

    setIsSending(true);
    try {
      await sendContactMessage({
          subject: `Inquiry from ${name}`,
          text: `From: ${name} (${email})\n\nMessage:\n${message}`,
          replyTo: email,
        });

      setSuccessMessage('Your message was sent.');
      setName('');
      setEmail('');
      setMessage('');
    } catch (error) {
      setFormError(error.message || 'Your message could not be sent. Check your connection and try again.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ headerShown: false, title: 'HyGrow | Hydroponic Monitoring and Market' }} />
      <PublicHeader activeRoute="home" />

      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        testID="public-page-content"
        style={styles.scroller}
        bounces={false}
        showsVerticalScrollIndicator={false}
        onLayout={({ nativeEvent }) => {
          setContentHeight(nativeEvent.layout.height);
          updateGalleryVisibility(nativeEvent.layout.height);
        }}
        onScroll={handlePageScroll}
        scrollEventThrottle={100}
        contentContainerStyle={styles.scrollContent}
      >
        {/* ========================================================================= */}
        {/* SECTION 1: CINEMATIC HERO SECTION                                         */}
        {/* ========================================================================= */}
        <View style={[styles.heroSection, isDesktop && contentHeight > 0 && { minHeight: contentHeight }]}>
          <LinearGradient
            colors={heroBackgroundColors}
            style={styles.heroBackgroundGradient}
          >
            {/* Top Atmospheric Ambient Glows */}
            <View style={styles.glowTopCenter} />
            <View style={styles.glowBottomRight} />

            {/* Hero Main Body: Split Desktop Architecture */}
            <View style={styles.heroGrid}>
              {/* Left Column: Headlines & Pitch */}
              <View style={styles.heroLeftCol}>
                <Text style={styles.heroTitle} accessibilityRole="header" aria-level={1}>
                  Monitor your{'\n'}
                  <Text style={styles.heroTitleAccent}>hydroponic farm.</Text>
                </Text>

                <Text style={styles.heroSubtitle}>
                  Track growing conditions, keep crop records, and find fresh produce from local growers.
                </Text>

                {/* Primary Action Buttons */}
                <View style={styles.heroActions}>
                  <PressableScale
                    style={styles.primaryBtn}
                    onPress={() => navigateWithTransition('/(tabs)/market', 'Marketplace', 'section')}
                    activeScale={0.96}
                    accessibilityRole="button"
                  >
                    <ShoppingBag size={17} color={themeColors.actionText} />
                    <Text style={styles.primaryBtnText}>Explore Marketplace</Text>
                  </PressableScale>

                  <PressableScale
                    style={styles.secondaryBtn}
                    accessibilityRole="button"
                    onPress={() => {
                      if (isAuthenticated) {
                        navigateWithTransition(
                          user?.role === 'customer' ? '/(tabs)/market' : '/(tabs)/dashboard',
                          user?.role === 'customer' ? 'Marketplace' : 'Dashboard',
                          'section',
                        );
                      } else {
                        navigateWithTransition('/login', 'Sign in', 'section');
                      }
                    }}
                    activeScale={0.96}
                  >
                    <Text style={styles.secondaryBtnText}>
                      {isAuthenticated ? (user?.role === 'customer' ? 'My market' : 'Open dashboard') : 'Sign in'}
                    </Text>
                    <ArrowRight size={16} color={themeColors.text} />
                  </PressableScale>
                </View>

              </View>

              {/* Right Column: Custom 3D Botanical Vector Composition */}
              <View style={styles.heroRightCol}>
                <HeroBotanicalVisual />
              </View>
            </View>

          </LinearGradient>
        </View>

        {/* ========================================================================= */}
        {/* SECTION 2: INTERACTIVE PRODUCT ARCHITECTURE SHOWCASE                      */}
        {/* ========================================================================= */}
        <View style={styles.sectionDark}>
          <View style={styles.sectionHeader}>
            <View style={styles.pillTag}>
              <Text style={styles.pillTagText}>HYGROW APP</Text>
            </View>
            <Text style={styles.sectionTitle}>Explore HyGrow</Text>
            <Text style={styles.sectionSubtitle}>
              See what you can do with a HyGrow account.
            </Text>
          </View>

          {/* Interactive Showcase Tabs */}
          <View style={styles.productTabsRow}>
            {[
              { id: 'telemetry', label: 'Sensor monitoring', icon: Radio },
              { id: 'ai', label: 'Plant health tools', icon: Bot },
              { id: 'market', label: 'Produce market', icon: ShoppingBag },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeProductTab === tab.id;
              return (
                <PressableScale
                  key={tab.id}
                  style={[styles.productTabBtn, isActive && styles.productTabBtnActive]}
                  onPress={() => setActiveProductTab(tab.id)}
                >
                  <Icon size={14} color={isActive ? themeColors.primary : themeColors.textSecondary} />
                  <Text style={[styles.productTabText, isActive && styles.productTabTextActive]}>
                    {tab.label}
                  </Text>
                </PressableScale>
              );
            })}
          </View>

          <View style={styles.productViewportContainer}>
            <View style={styles.viewportBody}>
              <View style={styles.demoContent} accessibilityLiveRegion="polite">
                <Text style={styles.demoHeading}>{productFeatures[activeProductTab].title}</Text>
                <Text style={styles.demoSub}>{productFeatures[activeProductTab].description}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* ========================================================================= */}
        {/* SECTION 3: HOW IT WORKS — STAGED ARCHITECTURAL FLOW                       */}
        {/* ========================================================================= */}
        <View style={styles.sectionLight}>
          <View style={styles.sectionHeader}>
            <View style={styles.pillTag}>
              <Text style={styles.pillTagText}>GROWING WITH HYGROW</Text>
            </View>
            <Text style={styles.sectionTitle}>From growing to harvest</Text>
            <Text style={styles.sectionSubtitle}>
              Use your station and the app at each stage of a crop.
            </Text>
          </View>

          <View style={styles.stepsGrid}>
            {[
              {
                step: '01',
                title: 'Nutrient Recirculation',
                desc: 'Circulate the nutrient solution through the growing channels and monitor its condition.',
                icon: Droplets,
                color: '#06B6D4',
              },
              {
                step: '02',
                title: 'Check sensor readings',
                desc: 'View temperature, humidity, pH, and dissolved solids when the corresponding sensors are connected.',
                icon: Radio,
                color: '#10B981',
              },
              {
                step: '03',
                title: 'Plant health tools',
                desc: 'Upload or capture a photo to get an AI-assisted leaf health check.',
                icon: Bot,
                color: '#8B5CF6',
              },
              {
                step: '04',
                title: 'Direct-to-Consumer Market',
                desc: 'Manage harvest inventory and choose which produce to list for buyers.',
                icon: ShoppingBag,
                color: '#F59E0B',
              },
            ].map((s, i) => {
              const Icon = s.icon;
              return (
                <View key={i} style={styles.stepCard}>
                  <View style={styles.stepHeader}>
                    <Text style={[styles.stepNum, { color: s.color }]}>{s.step}</Text>
                    <View style={[styles.stepIconWrap, { backgroundColor: s.color + '15' }]}>
                      <Icon size={18} color={s.color} />
                    </View>
                  </View>
                  <Text style={styles.stepTitle}>{s.title}</Text>
                  <Text style={styles.stepDesc}>{s.desc}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* ========================================================================= */}
        {/* SECTION 4: INSIDE THE FACILITY — CAROUSEL                                  */}
        {/* ========================================================================= */}
        <View style={styles.carouselSection} onLayout={handleCarouselLayout}>
          <View style={styles.sectionHeader}>
            <View style={styles.pillTag}>
              <Text style={styles.pillTagText}>HYDROPONICS</Text>
            </View>
            <Text style={styles.sectionTitle} accessibilityRole="header" aria-level={2}>Hydroponics gallery</Text>
            <Text style={styles.sectionSubtitle}>
              Indoor growing racks, greenhouse channels, and crops.
            </Text>
          </View>

          <HydroponicsGallery loadImages={galleryVisibility.loaded} inView={galleryVisibility.inView}
            styles={styles} themeColors={themeColors} />
        </View>

        {/* ========================================================================= */}
        {/* SECTION 5: AGRONOMY INQUIRY & CONTACT TRANSMISSION                        */}
        {/* ========================================================================= */}
        <View style={styles.feedbackSection}>
          <View style={styles.feedbackCardWrapper}>
            <View style={styles.feedbackCard}>
              <View style={styles.feedbackHeader}>
                <View style={styles.feedbackBadge}>
                  <Send size={12} color={themeColors.primary} />
                  <Text style={styles.feedbackBadgeText}>CONTACT</Text>
                </View>
                <Text style={styles.feedbackTitle}>Contact HyGrow</Text>
                <Text style={styles.feedbackDesc}>
                  Ask about a HyGrow station, the app, or the marketplace.
                </Text>
              </View>

              {Boolean(successMessage) && (
                <View style={styles.successContainer}>
                  <CheckCircle2 size={16} color={themeColors.primary} />
                  <Text style={styles.successText} accessibilityLiveRegion="polite">{successMessage}</Text>
                </View>
              )}
              {Boolean(formError) && <Text accessibilityRole="alert" style={[styles.successText, { color: themeColors.danger }]}>{formError}</Text>}

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Dr. Jane Smith"
                  placeholderTextColor={themeColors.textMuted}
                  value={name}
                  onChangeText={setName}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>Work Email</Text>
                <TextInput
                  style={styles.input}
                  placeholder="jane@organization.com"
                  placeholderTextColor={themeColors.textMuted}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>Project Requirement or Inquiry</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  placeholder="Describe your hydroponic system dimensions, sensor queries, or produce procurement requirements..."
                  placeholderTextColor={themeColors.textMuted}
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                />
              </View>

              <PressableScale
                style={styles.submitBtn}
                onPress={handleSendFeedback}
                disabled={isSending}
                activeScale={0.97}
              >
                {isSending ? (
                  <ActivityIndicator color={themeColors.actionText} />
                ) : (
                  <View style={styles.submitBtnInner}>
                    <Text style={styles.submitBtnText}>Transmit Inquiry</Text>
                    <Send size={15} color={themeColors.actionText} />
                  </View>
                )}
              </PressableScale>
            </View>
          </View>
        </View>

        {/* ========================================================================= */}
        {/* SECTION 6: ENTERPRISE FOOTER                                              */}
        {/* ========================================================================= */}
        <PublicFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (themeColors, screenWidth = 360) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: themeColors.adapt('#121212', themeColors.background),
  },
  scroller: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },

  // HERO SECTION
  heroSection: {
    position: 'relative',
    overflow: 'hidden',
    marginHorizontal: screenWidth >= 960 ? 0 : 12,
    marginTop: screenWidth >= 960 ? 0 : 12,
    borderRadius: screenWidth >= 960 ? 0 : 16,
  },
  heroBackgroundGradient: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: screenWidth >= 960 ? 44 : 28,
    paddingHorizontal: screenWidth >= 960 ? 44 : 20,
    position: 'relative',
  },
  glowTopCenter: {
    position: 'absolute',
    top: -100,
    left: '30%',
    width: 400,
    height: 300,
    borderRadius: 200,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', 'rgba(255, 255, 255, 0.18)'),
    ...Platform.select({
      web: { filter: 'blur(80px)' },
    }),
  },
  glowBottomRight: {
    position: 'absolute',
    bottom: 50,
    right: -50,
    width: 350,
    height: 350,
    borderRadius: 175,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.05)', 'rgba(255, 255, 255, 0.2)'),
    ...Platform.select({
      web: { filter: 'blur(90px)' },
    }),
  },

  // NAVBAR
  navbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 48,
    maxWidth: 1280,
    width: '100%',
    alignSelf: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandLogoWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.15)', themeColors.primaryGlow),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(16, 185, 129, 0.3)', themeColors.border),
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: 1.5,
  },
  systemStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', themeColors.primaryGlow),
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(16, 185, 129, 0.25)', themeColors.border),
    marginLeft: 6,
  },
  systemStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: themeColors.success,
  },
  systemStatusText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: themeColors.primary,
  },
  navActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  navLinkMarket: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  navLinkMarketText: {
    fontSize: 14,
    fontWeight: '600',
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
  },
  navSignInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: themeColors.action,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.3)', themeColors.border),
  },
  navSignInText: {
    fontSize: 14,
    fontWeight: '700',
    color: themeColors.actionText,
  },

  // HERO CONTENT
  heroGrid: {
    maxWidth: 1280,
    width: '100%',
    alignSelf: 'center',
    flexDirection: screenWidth >= 960 ? 'row' : 'column',
    alignItems: 'center',
    gap: screenWidth >= 960 ? Math.min(screenWidth * 0.045, 80) : 24,
  },
  heroLeftCol: {
    flex: 1,
    width: screenWidth >= 960 ? undefined : '100%',
  },
  heroRightCol: {
    flex: 1,
    width: screenWidth >= 960 ? undefined : '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', 'rgba(247, 245, 239, 0.62)'),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(16, 185, 129, 0.3)', 'rgba(10, 77, 60, 0.2)'),
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    alignSelf: 'flex-start',
    marginBottom: 16,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: themeColors.adapt('#34D399', themeColors.primaryDark),
  },
  heroTitle: {
    fontSize: screenWidth >= 960 ? Math.min(72, screenWidth * 0.046) : screenWidth >= 620 ? 46 : 36,
    fontWeight: '800',
    color: themeColors.text,
    letterSpacing: screenWidth >= 960 ? -2 : -1,
    lineHeight: screenWidth >= 960 ? Math.min(80, screenWidth * 0.052) : screenWidth >= 620 ? 53 : 41,
    marginBottom: 20,
  },
  heroTitleAccent: {
    color: themeColors.adapt(themeColors.primary, themeColors.primaryDark),
  },
  heroSubtitle: {
    fontSize: screenWidth >= 960 ? 19 : 16,
    color: themeColors.adapt(themeColors.textSecondary, themeColors.primaryDark),
    lineHeight: screenWidth >= 960 ? 29 : 24,
    marginBottom: 30,
    maxWidth: 540,
  },
  heroActions: {
    flexDirection: screenWidth < 460 ? 'column' : 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: themeColors.action,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 10,
    width: screenWidth < 460 ? '100%' : 'auto',
    ...Platform.select({
      web: {
        boxShadow: themeColors.adapt('0 4px 16px rgba(16, 185, 129, 0.35)', '0 6px 18px rgba(232, 65, 44, 0.22)'),
      },
    }),
  },
  primaryBtnText: {
    ...buttonLabelAlignment,
    fontSize: 15,
    fontWeight: '800',
    color: themeColors.adapt('#0B130E', themeColors.actionText),
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.06)', 'rgba(247, 245, 239, 0.72)'),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(255, 255, 255, 0.16)', 'rgba(10, 77, 60, 0.22)'),
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 10,
    width: screenWidth < 460 ? '100%' : 'auto',
  },
  secondaryBtnText: {
    ...buttonLabelAlignment,
    fontSize: 15,
    fontWeight: '700',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
  },
  trustChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  trustChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  trustChipText: {
    fontSize: 12,
    color: themeColors.adapt('#687D70', themeColors.textMuted),
    fontWeight: '600',
  },

  // METRICS KPI BANNER
  metricsContainer: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: screenWidth < 480 ? 8 : 12,
    marginTop: 12,
  },
  metricCard: {
    flex: 1,
    minWidth: screenWidth < 480 ? '47%' : 140,
    backgroundColor: themeColors.adapt('rgba(18, 29, 22, 0.75)', themeColors.surfaceGlass),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(255, 255, 255, 0.08)', 'rgba(10, 77, 60, 0.18)'),
    borderRadius: 12,
    padding: screenWidth < 480 ? 12 : 16,
    ...Platform.select({
      web: {
        backdropFilter: 'blur(8px)',
        boxShadow: themeColors.adapt('0 2px 8px rgba(0, 0, 0, 0.2)', '0 8px 24px rgba(10, 77, 60, 0.12)'),
      },
    }),
  },
  metricCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  metricCardLabel: {
    fontSize: 12,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    fontWeight: '600',
  },
  metricCardVal: {
    fontSize: 24,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: -0.5,
    marginVertical: 2,
  },
  metricCardSub: {
    fontSize: 12,
    color: themeColors.adapt('#687D70', themeColors.textMuted),
  },

  // SECTION DARK (SHOWCASE)
  sectionDark: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surfaceLight),
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  sectionHeader: {
    maxWidth: 800,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
    marginBottom: 40,
  },
  pillTag: {
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', themeColors.primaryGlow),
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(16, 185, 129, 0.25)', themeColors.border),
    marginBottom: 12,
  },
  pillTagText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: themeColors.primary,
  },
  sectionTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 8,
  },
  sectionSubtitle: {
    fontSize: 15,
    color: themeColors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 620,
  },

  // PRODUCT TABS
  productTabsRow: {
    maxWidth: 800,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 24,
  },
  productTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: themeColors.surface,
    borderWidth: 1,
    borderColor: themeColors.borderStrong,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 9999,
  },
  productTabBtnActive: {
    backgroundColor: themeColors.activeTint,
    borderColor: themeColors.primary,
  },
  productTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: themeColors.textSecondary,
  },
  productTabTextActive: {
    color: themeColors.primary,
    fontWeight: '700',
  },

  // PRODUCT VIEWPORT
  productViewportContainer: {
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.2)', themeColors.border),
    borderRadius: 16,
    overflow: 'hidden',
    ...Platform.select({
      web: {
        boxShadow: '0 12px 40px rgba(0, 0, 0, 0.45)',
      },
    }),
  },
  viewportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: themeColors.adapt('#0A130E', themeColors.surface),
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.07)',
  },
  viewportWindowControls: {
    flexDirection: 'row',
    gap: 6,
  },
  windowDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  viewportAddressBar: {
    fontSize: 12,
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    color: themeColors.adapt('#687D70', themeColors.textMuted),
  },
  viewportLiveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  viewportLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  viewportLiveText: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.primary,
  },
  viewportBody: {
    padding: screenWidth < 480 ? 14 : 24,
  },
  demoContent: {
    gap: 16,
  },
  demoTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  demoHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: -0.3,
  },
  demoSub: {
    fontSize: 13,
    color: themeColors.textSecondary,
    marginTop: 2,
  },
  demoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  demoMetricCard: {
    flex: 1,
    minWidth: 160,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
    borderRadius: 10,
    padding: 12,
  },
  demoMetricLabel: {
    fontSize: 12,
    color: themeColors.adapt('#687D70', themeColors.textMuted),
    fontWeight: '600',
  },
  demoMetricVal: {
    fontSize: 20,
    fontWeight: '800',
    marginVertical: 4,
    color: themeColors.adapt('#F8FAF8', themeColors.text),
  },
  demoUnit: {
    fontSize: 13,
    fontWeight: '500',
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
  },
  demoMetricStatus: {
    fontSize: 12,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
  },
  demoActuatorBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.08)', themeColors.primaryGlow),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(16, 185, 129, 0.25)', themeColors.border),
    padding: screenWidth < 480 ? 10 : 14,
    borderRadius: 10,
  },
  demoActuatorLeft: {
    gap: 2,
  },
  demoActuatorTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
  },
  demoActuatorState: {
    fontSize: 12,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
  },
  demoActuatorBadge: {
    backgroundColor: '#10B981',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  demoActuatorBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.adapt('#0B130E', themeColors.actionText),
    letterSpacing: 0.5,
  },

  // DEMO AI & MARKETPLACE
  demoAiBox: {
    flexDirection: 'row',
    gap: screenWidth < 480 ? 10 : 16,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    padding: screenWidth < 480 ? 12 : 18,
  },
  demoAiIconCircle: {
    width: screenWidth < 480 ? 38 : 48,
    height: screenWidth < 480 ? 38 : 48,
    borderRadius: 24,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.15)', themeColors.primaryGlow),
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoAiDetails: {
    flex: 1,
  },
  demoAiTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    marginBottom: 4,
  },
  demoAiDesc: {
    fontSize: 13,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    lineHeight: 18,
    marginBottom: 8,
  },
  demoAiAdvice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  demoAiAdviceText: {
    fontSize: 12,
    color: themeColors.primary,
    fontWeight: '600',
  },
  demoMarketCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    padding: screenWidth < 480 ? 12 : 18,
  },
  demoMarketLeft: {
    gap: 4,
  },
  marketPill: {
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.15)', themeColors.primaryGlow),
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  marketPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: themeColors.primary,
  },
  demoMarketTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
  },
  demoMarketSub: {
    fontSize: 13,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
  },
  demoMarketStock: {
    fontSize: 12,
    color: themeColors.adapt('#687D70', themeColors.textMuted),
  },
  demoMarketRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  demoMarketPrice: {
    fontSize: 24,
    fontWeight: '800',
    color: themeColors.primary,
  },
  demoMarketUnit: {
    fontSize: 12,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
  },
  demoPaymentPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 4,
  },
  demoPaymentText: {
    fontSize: 12,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    fontWeight: '600',
  },

  // SECTION LIGHT (STAGED FLOW)
  sectionLight: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  stepsGrid: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  stepCard: {
    flex: 1,
    minWidth: 240,
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
    borderRadius: 14,
    padding: 20,
  },
  stepHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  stepNum: {
    fontSize: 20,
    fontWeight: '800',
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
  },
  stepIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    marginBottom: 6,
  },
  stepDesc: {
    fontSize: 14,
    color: themeColors.textSecondary,
    lineHeight: 19,
  },

  // CAROUSEL SECTION
  carouselSection: {
    backgroundColor: themeColors.adapt('#121212', themeColors.background),
    paddingVertical: screenWidth < 600 ? 48 : 64,
    paddingHorizontal: screenWidth < 600 ? 16 : 24,
  },
  carouselContainer: {
    maxWidth: 1080,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
  },
  carouselImageFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    position: 'relative',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: themeColors.surfaceMuted,
    ...Platform.select({ web: { touchAction: 'pan-y' } }),
  },
  carouselPhoto: {
    width: '100%',
    height: '100%',
  },
  carouselCaption: {
    marginTop: 14,
    color: themeColors.text,
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
    textAlign: 'center',
  },
  carouselControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: screenWidth < 380 ? 4 : 8,
    marginTop: 10,
  },
  controlBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: themeColors.surface,
    borderWidth: 1,
    borderColor: themeColors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsWrap: {
    flexDirection: 'row',
  },
  dotTarget: {
    width: screenWidth < 380 ? 28 : 36,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: themeColors.textMuted,
  },
  activeDot: {
    width: 24,
    backgroundColor: themeColors.primary,
  },

  // FEEDBACK SECTION
  feedbackSection: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surfaceLight),
    paddingVertical: screenWidth < 480 ? 40 : 64,
    paddingHorizontal: screenWidth < 480 ? 16 : 24,
  },
  feedbackCardWrapper: {
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  feedbackCard: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surface),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(52, 211, 153, 0.25)', themeColors.border),
    borderRadius: 16,
    padding: screenWidth < 480 ? 18 : 28,
  },
  feedbackHeader: {
    marginBottom: 20,
  },
  feedbackBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.12)', themeColors.primaryGlow),
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  feedbackBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: themeColors.primary,
  },
  feedbackTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    marginBottom: 6,
  },
  feedbackDesc: {
    fontSize: 14,
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    lineHeight: 20,
  },
  successContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.15)', themeColors.primaryGlow),
    borderWidth: 1,
    borderColor: themeColors.adapt('rgba(16, 185, 129, 0.3)', themeColors.border),
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  successText: {
    fontSize: 13,
    color: themeColors.primary,
    fontWeight: '600',
  },
  formGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  input: {
    backgroundColor: themeColors.adapt('#1C1C1C', themeColors.surfaceLight),
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    fontSize: 15,
  },
  textArea: {
    minHeight: 90,
    textAlignVertical: 'top',
  },
  submitBtn: {
    backgroundColor: themeColors.action,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 8,
  },
  submitBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  submitBtnText: {
    ...buttonLabelAlignment,
    fontSize: 15,
    fontWeight: '800',
    color: themeColors.adapt('#0B130E', themeColors.actionText),
  },

  // FOOTER
  footer: {
    backgroundColor: themeColors.adapt('#151719', themeColors.surfaceMuted),
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  footerBrandRow: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    gap: 8,
    marginBottom: 28,
  },
  footerBrandTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: themeColors.adapt('#F8FAF8', themeColors.text),
    letterSpacing: 1.2,
  },
  footerTagline: {
    fontSize: 14,
    color: themeColors.adapt('#687D70', themeColors.textMuted),
    maxWidth: 500,
    lineHeight: 18,
  },
  footerDivider: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    marginBottom: 24,
  },
  footerBottomRow: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    flexDirection: screenWidth > 768 ? 'row' : 'column',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
  },
  footerCopyright: {
    fontSize: 13,
    color: themeColors.adapt('#687D70', themeColors.textMuted),
  },
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  footerLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: themeColors.adapt('#9CB0A2', themeColors.textSecondary),
  },
  footerDot: {
    color: '#4D7C6F',
  },
  liveSystemPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: themeColors.adapt('rgba(255, 255, 255, 0.1)', themeColors.primaryGlow),
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  liveSystemPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: themeColors.primary,
  },
});
