import SafeImage from '../../../src/components/SafeImage';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  useWindowDimensions,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Pressable,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Sparkles } from 'lucide-react-native';
import useInventory from '../../../src/hooks/useInventory';
import { usesCoolifyAccounts } from '../../../src/services/coolifyAccount';
import useAppStore from '../../../src/store/useAppStore';
import { useThemeColors, spacing, borderRadius, typography, buttonLabelAlignment } from '../../../src/theme/theme';
import { getProduceImageSource, getPublicProducePhotoUrl, PRODUCE_PRESETS } from '../../../src/utils/produceImages';
import { findCropPreset, getCropPresetKey } from '../../../src/utils/plantThresholds';
import { PressableScale } from '../../../src/components/PressableScale';

const CATEGORIES = ['Vegetables', 'Fruits', 'Herbs', 'Microgreens', 'Supplies'];
const UNITS = ['kg', 'g', 'piece', 'bundle', 'tray', 'pack', 'set', 'L'];

export default function EditInventoryScreen() {
  const router = useRouter();
  const { inventoryId, returnTo, harvestCrop } = useLocalSearchParams();
  const goBack = () => router.canGoBack() ? router.back() : router.replace(returnTo === 'listed' ? '/inventory/listed' : '/inventory');
  const {
    inventory,
    loading: inventoryLoading,
    error: inventoryError,
    fetchInventory,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    listItemToMarket,
    unlistInventoryItem,
  } = useInventory();
  const user = useAppStore((state) => state.user);

  const { width } = useWindowDimensions();
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, width), [themeColors, width]);

  const harvestName = !inventoryId && typeof harvestCrop === 'string' ? harvestCrop.trim().slice(0, 100) : '';
  const [name, setName] = useState(harvestName);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(() => findCropPreset(harvestName)?.category ?? 'Vegetables');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState(harvestName ? 'g' : 'kg');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const saving = useRef(false);
  const [createdDraft, setCreatedDraft] = useState(null);
  const itemId = inventoryId || createdDraft?.id;
  const isEditing = !!itemId;
  const editingItem = inventory.find((item) => item.id === itemId) ?? createdDraft;
  const waitingForItem = isEditing && !editingItem;
  const visibleError = error || (waitingForItem && !inventoryLoading && (inventoryError || 'Inventory item was not found.'));
  const cropKey = getCropPresetKey(name);

  useEffect(() => {
    if (user?.role === 'farmer' || user?.role === 'admin') {
      const unsubscribe = fetchInventory();
      return () => {
        if (typeof unsubscribe === 'function') unsubscribe();
      };
    }
  }, [fetchInventory, user?.id, user?.role]);

  useEffect(() => {
    if (editingItem) {
      setName(editingItem.name);
      setDescription(editingItem.description || '');
      setCategory(editingItem.category);
      setQuantity(editingItem.quantity.toString());
      setUnit(editingItem.unit);
      setPrice(editingItem.price_per_unit.toString());
      setImageUrl(editingItem.image_url || '');
    }
  }, [editingItem]);

  const validateForm = () => {
    if (!name.trim()) {
      setError('Name is required');
      return false;
    }
    const stock = Number(quantity);
    if (usesCoolifyAccounts && (!quantity.trim() || !Number.isSafeInteger(stock) || stock < 0 || stock > 1_000_000)) {
      setError('Enter a whole stock quantity from 0 to 1,000,000.');
      return false;
    }
    if (!usesCoolifyAccounts && (!quantity.trim() || !Number.isFinite(stock) || stock < 0)) {
      setError('Enter a stock quantity of 0 or more.');
      return false;
    }
    const unitPrice = usesCoolifyAccounts ? Number(price) : parseFloat(price);
    if (!price.trim() || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      setError('Price must be greater than 0');
      return false;
    }
    if (imageUrl.trim() && !getPublicProducePhotoUrl(imageUrl)) {
      setError('Enter a public HTTP or HTTPS photo link, or leave it blank to use the crop image.');
      return false;
    }
    return true;
  };

  const handleSave = async (publish = false) => {
    if (saving.current || loading || waitingForItem || !validateForm()) return;
    if (publish && Number(quantity) <= 0) { setError('Add stock before listing this item.'); return; }

    saving.current = true;
    let stockSaved = false;
    try {
      setLoading(true);
      setError('');

      const itemData = {
        name: name.trim(),
        description: description.trim() || null,
        category,
        quantity: usesCoolifyAccounts ? Number(quantity) : parseFloat(quantity),
        unit,
        price_per_unit: usesCoolifyAccounts ? Number(price) : parseFloat(price),
        image_url: getPublicProducePhotoUrl(imageUrl),
      };

      let savedItem;
      if (isEditing) {
        await updateInventoryItem(itemId, itemData);
        savedItem = { ...editingItem, ...itemData, id: itemId };
      } else {
        savedItem = await addInventoryItem(itemData);
        if (publish) setCreatedDraft(savedItem);
      }
      stockSaved = true;
      if (publish) await listItemToMarket(savedItem);

      goBack();
    } catch (err) {
      const message = err.message || 'Try again in a moment.';
      setError(stockSaved && publish ? 'Stock saved. Could not list it. ' + message : message);
    } finally {
      saving.current = false;
      setLoading(false);
    }
  };

  const executeDelete = async () => {
    try {
      setLoading(true);
      await deleteInventoryItem(itemId);
      goBack();
    } catch (err) {
      setError(err.message || 'Failed to delete item');
      setLoading(false);
    }
  };

  const handleDelete = () => {
    if (Platform.OS === 'web') {
      const confirmed = window.confirm('Are you sure you want to delete this item from your inventory?');
      if (confirmed) {
        executeDelete();
      }
    } else {
      Alert.alert(
        'Delete Item',
        'Are you sure you want to delete this item from your inventory?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: executeDelete,
          },
        ]
      );
    }
  };

  const handleListToMarket = () => handleSave(true);

  const handleUnlistFromMarket = async () => {
    if (!editingItem) return;

    try {
      setLoading(true);
      setError('');

      await unlistInventoryItem(itemId);

      Alert.alert('Success', 'Item has been unlisted from the market.');
      goBack();
    } catch (err) {
      setError(err.message || 'Failed to unlist item');
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable onPress={goBack} style={styles.backBtn}>
          <ArrowLeft size={16} color={themeColors.accent} />
          <Text style={styles.backText}>Inventory</Text>
        </Pressable>

        <Text style={styles.title}>
          {isEditing ? 'Edit Item' : 'Add to Inventory'}
        </Text>

        {visibleError ? (
          <View style={styles.errorContainer}>
            <Text accessibilityRole="alert" style={styles.errorText}>{visibleError}</Text>
          </View>
        ) : null}

        {/* Live Produce Visual Preview */}
        <View style={styles.imagePreviewSection}>
          <View style={styles.imagePreviewWrap}>
            <SafeImage
              source={getProduceImageSource(name, category, imageUrl)}
              style={styles.imagePreview}
              resizeMode="cover"
            />
            <View style={styles.imagePreviewBadge}>
              <Sparkles size={11} color={themeColors.primaryLight} />
              <Text style={styles.imagePreviewBadgeText}>Photo preview</Text>
            </View>
          </View>

          <Text style={styles.presetHeading}>Choose a crop from the Plant Logs catalog</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.presetsRow}
            contentContainerStyle={styles.presetsContent}
          >
            {PRODUCE_PRESETS.map((preset) => {
              const isSelected = cropKey === preset.key;
              return (
                <Pressable
                  key={preset.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  disabled={loading}
                  style={[styles.presetCard, isSelected && styles.presetCardActive]}
                  onPress={() => {
                    if (!isSelected) {
                      setName(preset.name);
                      setCategory(preset.category);
                    }
                  }}
                >
                  <SafeImage source={getProduceImageSource(preset.name, preset.category)} style={styles.presetThumb} />
                  <Text style={[styles.presetText, isSelected && styles.presetTextActive]} numberOfLines={1}>
                    {preset.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Custom Image URL (Optional) */}
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Custom photo link (optional)</Text>
          <TextInput
            accessibilityLabel="Custom photo link"
            style={styles.input}
            placeholder="Leave blank to use the crop image"
            placeholderTextColor={themeColors.textMuted}
            value={imageUrl}
            onChangeText={setImageUrl}
            editable={!loading}
            autoCapitalize="none"
          />
        </View>

        {/* Name */}
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Item Name *</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g., Fresh Hydroponic Lettuce"
            placeholderTextColor={themeColors.textMuted}
            value={name}
            onChangeText={setName}
            editable={!loading}
          />
        </View>

        {/* Description */}
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Description</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Describe your product..."
            placeholderTextColor={themeColors.textMuted}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            editable={!loading}
          />
        </View>

        {/* Category */}
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Category</Text>
          <View style={styles.chipContainer}>
            {CATEGORIES.map((cat) => (
              <Pressable
                key={cat}
                style={[styles.chip, category === cat && styles.chipActive]}
                onPress={() => !loading && setCategory(cat)}
              >
                <Text style={[styles.chipText, category === cat && styles.chipTextActive]}>
                  {cat}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Quantity and Unit */}
        <View style={styles.row}>
          <View style={[styles.inputGroup, styles.formField]}>
            <Text style={styles.label}>Quantity *</Text>
            <TextInput
              style={styles.input}
              placeholder="0"
              placeholderTextColor={themeColors.textMuted}
              value={quantity}
              onChangeText={setQuantity}
              keyboardType={usesCoolifyAccounts ? 'number-pad' : 'decimal-pad'}
              editable={!loading}
            />
          </View>
          <View style={[styles.inputGroup, styles.formField]}>
            <Text style={styles.label}>Unit</Text>
            <View style={styles.chipContainerSmall}>
              {UNITS.slice(0, 4).map((u) => (
                <Pressable
                  key={u}
                  style={[styles.chipSmall, unit === u && styles.chipActive]}
                  onPress={() => !loading && setUnit(u)}
                >
                  <Text style={[styles.chipTextSmall, unit === u && styles.chipTextActive]}>
                    {u}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>

        {/* Price */}
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Price per Unit (₹) *</Text>
          <TextInput
            style={styles.input}
            placeholder="0"
            placeholderTextColor={themeColors.textMuted}
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
            editable={!loading}
          />
        </View>

        {/* Save Button */}
        <Pressable
          style={({ pressed }) => [styles.saveBtn, pressed && styles.pressed, (loading || waitingForItem) && styles.disabled]}
          onPress={() => handleSave()}
          disabled={loading || waitingForItem}
        >
          {loading || (waitingForItem && inventoryLoading) ? (
            <ActivityIndicator color={themeColors.background} />
          ) : (
            <Text style={styles.saveBtnText}>
              {isEditing ? 'Update Item' : 'Add to Inventory'}
            </Text>
          )}
        </Pressable>

        {/* Publish saved stock or unlist an existing item. */}
        {(!isEditing || editingItem) && (
          <View style={styles.marketSection}>
            <Text style={styles.marketSectionTitle}>Marketplace listing</Text>
            <Text style={[styles.label, { color: themeColors.textSecondary }]}>{Number(quantity) > 0 ? 'Only listed, in-stock items are available to customers.' : 'Add stock before listing. Sold-out items are hidden from customers.'}</Text>
            {editingItem?.is_listed ? (
              <Pressable
                style={({ pressed }) => [styles.unlistBtn, pressed && styles.pressed]}
                onPress={handleUnlistFromMarket}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color={themeColors.warning} />
                ) : (
                  <Text style={styles.unlistBtnText}>Unlist from Market</Text>
                )}
              </Pressable>
            ) : (
              <Pressable
                style={({ pressed }) => [styles.listBtn, pressed && styles.pressed, (loading || Number(quantity) <= 0) && styles.disabled]}
                onPress={handleListToMarket}
                disabled={loading || waitingForItem || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0}
              >
                {loading ? (
                  <ActivityIndicator color={themeColors.background} />
                ) : (
                  <Text style={styles.listBtnText}>Save & list on Marketplace</Text>
                )}
              </Pressable>
            )}
          </View>
        )}

        {/* Delete Button - Only for editing */}
        {isEditing && !waitingForItem && (
          <Pressable
            style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
            onPress={handleDelete}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={themeColors.danger} />
            ) : (
              <Text style={styles.deleteBtnText}>Delete from Inventory</Text>
            )}
          </Pressable>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors, width = 1024) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: width < 360 ? 12 : width < 600 ? 16 : spacing.lg,
    paddingTop: 16,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.md,
    alignSelf: 'flex-start',
  },
  backText: {
    ...typography.body,
    color: colors.accent,
    fontWeight: '600',
  },
  title: {
    ...typography.h1,
    marginBottom: spacing.lg,
    color: colors.text,
  },
  errorContainer: {
    backgroundColor: colors.danger + '20',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  errorText: {
    ...typography.body,
    color: colors.danger,
  },
  imagePreviewSection: {
    marginBottom: spacing.lg,
    backgroundColor: colors.adapt('#191C1E', colors.surface),
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.adapt('rgba(52, 211, 153, 0.22)', colors.border),
  },
  imagePreviewWrap: {
    height: 160,
    borderRadius: borderRadius.md,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.adapt('#151719', colors.surfaceMuted),
    marginBottom: spacing.md,
  },
  imagePreview: {
    width: '100%',
    height: '100%',
  },
  imagePreviewBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.adapt('rgba(12, 12, 12, 0.85)', 'rgba(8, 18, 13, 0.85)'),
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.adapt('rgba(52, 211, 153, 0.3)', colors.border),
  },
  imagePreviewBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.adapt('#34D399', colors.primaryLight),
    letterSpacing: 0.6,
  },
  presetHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.adapt('#9CB0A2', colors.textSecondary),
    marginBottom: 8,
  },
  presetsRow: {
    marginBottom: 4,
  },
  presetsContent: {
    gap: 8,
  },
  presetCard: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderRadius: 8,
    paddingRight: 10,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  presetCardActive: {
    borderColor: colors.adapt('#10B981', colors.borderActive),
    backgroundColor: colors.primaryGlow,
  },
  presetThumb: {
    width: 42,
    height: 42,
  },
  presetText: {
    fontSize: 13,
    color: colors.adapt('#9CB0A2', colors.textSecondary),
    fontWeight: '500',
  },
  presetTextActive: {
    color: colors.adapt('#34D399', colors.primaryLight),
    fontWeight: '700',
  },
  inputGroup: {
    marginBottom: spacing.lg,
  },
  label: {
    ...typography.label,
    marginBottom: spacing.sm,
    color: colors.text,
  },
  input: {
    width: '100%',
    minWidth: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    color: colors.text,
    fontSize: 18,
  },
  textArea: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
  formField: { flexGrow: width < 600 ? 0 : 1, flexShrink: width < 600 ? 0 : 1, flexBasis: width < 600 ? 'auto' : 0, minWidth: 0, width: width < 600 ? '100%' : undefined },
  row: {
    gap: 12,
    flexDirection: width < 600 ? 'column' : 'row',
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chipContainerSmall: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSmall: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.primary + '20',
    borderColor: colors.primary,
  },
  chipText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  chipTextSmall: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.accent,
    fontWeight: '600',
  },
  saveBtn: {
    backgroundColor: colors.action,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  saveBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '700',
    color: colors.actionText,
  },
  marketSection: {
    marginTop: spacing.xl,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  marketSectionTitle: {
    ...typography.h3,
    marginBottom: spacing.md,
    color: colors.text,
  },
  listBtn: {
    backgroundColor: colors.info,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
  },
  listBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '700',
    color: colors.adapt('#FFFFFF', colors.text),
  },
  unlistBtn: {
    backgroundColor: colors.warning + '20',
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.warning,
  },
  unlistBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '600',
    color: colors.warning,
  },
  deleteBtn: {
    backgroundColor: colors.danger + '20',
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    marginTop: spacing.lg,
    borderWidth: 1,
    borderColor: colors.danger + '40',
  },
  deleteBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '600',
    color: colors.danger,
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.5,
  },
});
