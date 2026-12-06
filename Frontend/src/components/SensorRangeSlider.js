import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

const inset = 10;
const asPercent = value => value.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

export default function SensorRangeSlider({ name, values, bounds, editable, step, colors, onChange, disabled, motionKey }) {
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
      const value = bounds[0] + x / trackWidth * (bounds[1] - bounds[0]);
      const index = editable.reduce((closest, candidate) => Math.abs(values[candidate] - value) < Math.abs(values[closest] - value) ? candidate : closest);
      drag.current = { index, value, trackWidth, span: bounds[1] - bounds[0] };
      setActiveIndex(index);
      current.current.onChange(index, value, current.current.step);
    },
    onPanResponderMove: (_event, gesture) => {
      if (!drag.current) return;
      const { index, value, trackWidth, span } = drag.current;
      current.current.onChange(index, value + gesture.dx / trackWidth * span, current.current.step);
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: () => { drag.current = null; },
    onPanResponderTerminate: () => { drag.current = null; },
  }), []);

  return <View {...responder.panHandlers} testID="sensor-range-slider" accessible
    accessibilityRole="adjustable" accessibilityLabel={name + ' range. Use the limits below to select a boundary precisely.'}
    accessibilityValue={{ min: bounds[0], max: bounds[1], now: values[selectedIndex] }}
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
      {width > 2 * inset && editable.map((_index, offset) => <Animated.View key={offset}
        style={[styles.thumb, { left: percentValues[colors.length + offset] }]} />)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  touch: { height: 44, paddingHorizontal: inset, touchAction: 'none' },
  scale: { flex: 1, justifyContent: 'center' },
  track: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 12 },
  thumb: { position: 'absolute', top: 9, marginLeft: -7, width: 14, height: 14, borderRadius: 7, borderWidth: 2,
    backgroundColor: '#FFFFFF', borderColor: '#164D3B' },
});
