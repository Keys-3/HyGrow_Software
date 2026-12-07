import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import SafeImage from './SafeImage';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';
import { getProduceImageSource } from '../utils/produceImages';

export default function MarketListingCard({ listing, onPress }) {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const unit = String(listing.unit || 'unit').replace(/^per\s+/i, '');
  const currency = !listing.currency || listing.currency === 'INR' ? '₹' : listing.currency;
  const price = Number.isFinite(listing.price) ? listing.price.toLocaleString('en-IN') : '—';
  const grower = listing.seller?.name || listing.farmer_name || 'Local farm';
  return <PressableScale accessibilityRole="button" accessibilityLabel={'View ' + listing.title + ', ' + currency + price + ' per ' + unit} onPress={onPress} style={styles.card} {...(Platform.OS === 'web' && colors.isDarkMode && { dataSet: { hygrowPanel: 'true' } })}>
    <View style={styles.imageWrap}><SafeImage source={getProduceImageSource(listing.title, listing.category, listing.imageUrl || listing.image_url)} style={styles.image} resizeMode="cover" /><View style={styles.availability}><Text style={styles.availabilityText}>{listing.stock > 0 ? listing.stock + ' available' : 'Sold out'}</Text></View></View>
    <View style={styles.content}>
      {!!listing.category && <Text style={styles.category}>{listing.category}</Text>}
      <Text style={styles.title} numberOfLines={2}>{listing.title}</Text>
      <View style={styles.growerRow}><View style={styles.avatar}><Text style={styles.avatarText}>{grower.charAt(0).toUpperCase()}</Text></View><View style={styles.growerCopy}><Text style={styles.grower} numberOfLines={1}>{grower}</Text>{!!(listing.seller?.location || listing.farmer_location) && <Text style={styles.location} numberOfLines={1}>{listing.seller?.location || listing.farmer_location}</Text>}</View></View>
      <View style={styles.footer}>
        <View style={styles.priceGroup}><Text style={styles.price}>{currency}{price}</Text><Text style={styles.unit}> / {unit}</Text></View>
        <View style={styles.viewLink}><Text style={styles.viewLabel}>View produce</Text><ChevronRight size={16} color={colors.accent} /></View>
      </View>
    </View>
  </PressableScale>;
}
const createStyles = (colors) => StyleSheet.create({
  card: { width: '100%', minWidth: 0, maxWidth: '100%', marginBottom: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, overflow: 'hidden' },
  imageWrap: { position: 'relative' },
  availability: { position: 'absolute', top: 12, right: 12, backgroundColor: colors.surface, borderRadius: borderRadius.full, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: colors.border },
  availabilityText: { fontSize: 11, fontWeight: '700', color: colors.accent },
  image: { width: '100%', height: 180, backgroundColor: colors.surfaceLight },
  content: { padding: spacing.md, minWidth: 0, gap: 8 },
  category: { fontSize: 12, color: colors.textMuted },
  title: { fontSize: 19, lineHeight: 25, fontWeight: '700', color: colors.text, flexShrink: 1 },
  growerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  avatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surfaceLight, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 12, fontWeight: '700', color: colors.accent },
  growerCopy: { flex: 1, minWidth: 0 },
  location: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
  viewLink: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.surfaceLight, borderRadius: borderRadius.md, paddingHorizontal: 10, paddingVertical: 10, minHeight: 44 },
  viewLabel: { fontSize: 12, fontWeight: '600', color: colors.accent },
  grower: { fontSize: 13, color: colors.textSecondary, flexShrink: 1 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border, alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.sm, minWidth: 0 },
  priceGroup: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', flexGrow: 1, flexShrink: 1, flexBasis: 100, minWidth: 0 },
  price: { fontSize: 20, fontWeight: '700', color: colors.text, flexShrink: 1 },
  unit: { fontSize: 13, color: colors.textSecondary },
  stock: { fontSize: 12, color: colors.accent, flexShrink: 1 },
});
