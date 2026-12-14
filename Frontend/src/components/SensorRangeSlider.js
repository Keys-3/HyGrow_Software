import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useThemeColors } from '../theme/theme';

const inset = 12;
const gripWidth = 18, gripHeight = 24;
const boundaryLabels = ['Warning starts', 'Optimal starts', 'Optimal ends', 'Warning ends'];
const asPercent = value => value.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

export default function SensorRangeSlider({ name, values, bounds, editable, step, colors, onChange, disabled, motionKey }) {
  const theme = useThemeColors();
  const [width, setWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(editable[0]);
  const drag = useRef(null);
  const current = useRef(null);
  current.current = { values, bounds, editable, step, width, onChange, disabled };
  const selectedIndex = editable.includes(activeIndex) ? activeIndex : editable[0];
  const reducedMotion = useReducedMotion();
  const previousMotionKey = useRef(motionKey);
  const [lower, upper] = bounds;
  const [warningMin, optimalMin, optimalMax, warningMax] = values;
  const positions = useMemo(() => {
    const boundaries = [lower, warningMin, optimalMin, optimalMax, warningMax, upper];
    const span = upper - lower;
    const widths = boundaries.slice(1).map((end, index) => Math.max(0, (end - boundaries[index]) / span));
    const handles = editable.map(index => (boundaries[index + 1] - lower) / span);
    return [...widths, ...handles];
  }, [lower, upper, warningMin, optimalMin, optimalMax, warningMax, editable]);
  const [animatedValues] = useState(() => positions.map(value => new Animated.Value(value)));
  const percentValues = useMemo(() => animatedValues.map(asPercent), [animatedValues]);

  useLayoutEffect(() => {
    const transition = previousMotionKey.current !== motionKey && !reducedMotion;
    previousMotionKey.current = motionKey;
    if (!transition) {
      animatedValues.forEach((value, index) => value.setValue(positions[index]));
      return;
    }
    const animation = Animated.parallel(animatedValues.map((value, index) => Animated.timing(value, {
      toValue: positions[index], duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    })));
    animation.start();
    return () => animation.stop();
  }, [animatedValues, motionKey, positions, reducedMotion]);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !current.current.disabled,
    onPanResponderGrant: event => {
      const { values, bounds, editable, width } = current.current;
      const x = event.nativeEvent.locationX - inset;
      const trackWidth = Math.max(1, width - 2 * inset);
      const span = bounds[1] - bounds[0];
      const value = bounds[0] + x / trackWidth * span;
      const closest = editable.reduce((selected, candidate) => Math.abs(values[candidate] - value) < Math.abs(values[selected] - value) ? candidate : selected);
      const coincident = editable.filter(index => values[index] === values[closest]);
      const index = value > values[closest] ? coincident.at(-1) : coincident[0];
      const onGrip = Math.abs(value - values[index]) * trackWidth / span <= gripWidth / 2;
      drag.current = { index, value: onGrip ? values[index] : value, trackWidth, span, coincident: onGrip ? coincident : [] };
      setActiveIndex(index);
      if (!onGrip) current.current.onChange(index, value, current.current.step);
    },
    onPanResponderMove: (_event, gesture) => {
      if (!drag.current) return;
      const { value, trackWidth, span, coincident } = drag.current;
      if (coincident.length > 1 && gesture.dx !== 0) {
        drag.current.index = gesture.dx > 0 ? coincident.at(-1) : coincident[0];
        drag.current.coincident = [];
        setActiveIndex(drag.current.index);
      }
      current.current.onChange(drag.current.index, value + gesture.dx / trackWidth * span, current.current.step);
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: () => { drag.current = null; },
    onPanResponderTerminate: () => { drag.current = null; },
  }), []);

  const webControls = Platform.OS === 'web' ? {
    tabIndex: disabled ? -1 : 0,
    'aria-valuemin': bounds[0],
    'aria-valuemax': bounds[1],
    'aria-valuenow': values[selectedIndex],
    'aria-valuetext': boundaryLabels[selectedIndex] + ': ' + values[selectedIndex],
    onKeyDown: event => {
      if (disabled) return;
      const delta = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (delta) onChange(selectedIndex, values[selectedIndex] + delta * step, step);
      else if (event.key === 'PageUp' || event.key === 'PageDown') {
        const position = editable.indexOf(selectedIndex) + (event.key === 'PageUp' ? 1 : -1);
        setActiveIndex(editable[Math.min(editable.length - 1, Math.max(0, position))]);
      } else return;
      event.preventDefault();
    },
  } : {};
  const instructions = Platform.OS === 'web' ? ' Use the arrows to adjust, and Page Up or Page Down to select a boundary.' : '';

  return <View {...responder.panHandlers} {...webControls} testID="sensor-range-slider" accessible
    accessibilityRole="adjustable" accessibilityLabel={name + ' range.' + instructions}
    accessibilityState={{ disabled }}
    accessibilityValue={{ min: bounds[0], max: bounds[1], now: values[selectedIndex], text: boundaryLabels[selectedIndex] + ': ' + values[selectedIndex] }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={event => {
      const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      if (!disabled) onChange(selectedIndex, values[selectedIndex] + direction * step, step);
    }}
    onLayout={event => setWidth(event.nativeEvent.layout.width)} style={styles.touch}>
    <View pointerEvents="none" style={styles.scale}>
      <View style={styles.track}>
        {colors.map((color, index) => <Animated.View key={index} style={{
          backgroundColor: color, width: percentValues[index],
        }} />)}
      </View>
      {width > 2 * inset && editable.map((index, offset) => {
        const active = index === selectedIndex;
        const color = active ? theme.accent : theme.textSecondary;
        return <Animated.View key={index} testID={'sensor-range-grip-' + index}
          style={[styles.thumb, { left: percentValues[colors.length + offset], borderColor: color,
            backgroundColor: theme.surface, zIndex: active ? 1 : 0 }]}>
          <View style={[styles.gripLine, { backgroundColor: color }]} />
          <View style={[styles.gripLine, { backgroundColor: color }]} />
        </Animated.View>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  touch: { height: 44, paddingHorizontal: inset, touchAction: 'none' },
  scale: { flex: 1, justifyContent: 'center' },
  track: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden' },
  thumb: { position: 'absolute', top: '50%', marginTop: -gripHeight / 2, marginLeft: -gripWidth / 2,
    width: gripWidth, height: gripHeight, borderRadius: 5, borderWidth: 2,
    flexDirection: 'row', gap: 2, alignItems: 'center', justifyContent: 'center' },
  gripLine: { width: 1, height: 8, borderRadius: 1 },
});
