import { Image, StyleSheet, View } from 'react-native';

export function GoogleMark({ size = 18 }) {
  return <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.tile}>
    <Image source={require('../../assets/branding/google-g.png')} style={{ width: size, height: size }} resizeMode="contain" />
  </View>;
}

const styles = StyleSheet.create({
  tile: { backgroundColor: '#FFFFFF', borderRadius: 5, padding: 3, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
});
