import { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

export default function SensorRangeSlider({ name, values, bounds, editable, step, colors, onChange, disabled }) {
  const [width, setWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(editable[0]);
  const drag = useRef(null);
  const current = useRef(null);
  current.current = { values, bounds, editable, step, width, onChange, disabled };
  const inset = 10;
  const position = value => (value - bounds[0]) / (bounds[1] - bounds[0]);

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

  const boundaries = [bounds[0], ...values, bounds[1]];
  return <View {...responder.panHandlers} testID="sensor-range-slider" accessible
    accessibilityRole="adjustable" accessibilityLabel={name + ' range. Use the limits below to select a boundary precisely.'}
    accessibilityValue={{ min: bounds[0], max: bounds[1], now: values[activeIndex] }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={event => {
      const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      if (!disabled) onChange(activeIndex, values[activeIndex] + direction * step, step);
    }}
    onLayout={event => setWidth(event.nativeEvent.layout.width)} style={styles.touch}>
    <View pointerEvents="none" style={styles.track}>
      {colors.map((color, index) => <View key={index} style={{ backgroundColor: color,
        flex: Math.max(0, position(boundaries[index + 1]) - position(boundaries[index])) }} />)}
    </View>
    {width > 20 && editable.map(index => <View pointerEvents="none" key={index} style={[styles.thumb, {
      left: inset + position(values[index]) * (width - 2 * inset) - 7, backgroundColor: colors[2],
    }]} />)}
  </View>;
}

const styles = StyleSheet.create({
  touch: { height: 44, justifyContent: 'center', paddingHorizontal: 10, touchAction: 'none' },
  track: { flexDirection: 'row', height: 9, borderRadius: 5, overflow: 'hidden' },
  thumb: { position: 'absolute', width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: '#FFFFFF' },
});
