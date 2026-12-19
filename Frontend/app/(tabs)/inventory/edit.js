import { useState, useEffect, useMemo, useRef } from 'react';
import {
  View, useWindowDimensions, Text, StyleSheet, ScrollView, TextInput, Pressable,
  ActivityIndicator, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { ArrowLeft, ArrowRight, Camera, ChevronDown, ChevronUp, ImagePlus, Leaf, Trash2 } from 'lucide-react-native';
import useInventory from '../../../src/hooks/useInventory';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { InventoryPhoto } from '../../../src/components/inventory/InventoryPhoto';
import { FloatingNotice } from '../../../src/components/FloatingNotice';
import { readPhotoBase64 } from '../../../src/services/logPhotoFiles';
import useAppStore from '../../../src/store/useAppStore';
import { useThemeColors, typography, buttonLabelAlignment } from '../../../src/theme/theme';
import { getPublicProducePhotoUrl, PRODUCE_PRESETS } from '../../../src/utils/produceImages';
import { findCropPreset, getCropPresetKey } from '../../../src/utils/plantThresholds';
import { inventoryMoney, inventoryPricePaise, inventoryProceeds } from '../../../src/utils/inventorySections';
import { getDesktopSidebarMetrics } from '../../../src/utils/appNavigation';

const CATEGORIES = ['Vegetables', 'Fruits', 'Herbs', 'Microgreens', 'Supplies'];
const UNITS = ['kg', 'g', 'piece', 'bundle', 'tray', 'pack', 'set', 'L'];

function Choice({ values, selected, onSelect, disabled, styles }) {
  const options = values.includes(selected) ? values : [...values, selected];
  return <View style={styles.wrap}>
    {options.map(value => <Pressable key={value} disabled={disabled} accessibilityRole="button"
      accessibilityState={{ selected: value === selected }} onPress={() => onSelect(value)}
      style={({ pressed }) => [styles.choice, value === selected && styles.chosen, pressed && styles.pressed]}>
      <Text style={[styles.option, value === selected && styles.chosenLabel]}>{value}</Text>
    </Pressable>)}
  </View>;
}

export default function EditInventoryScreen() {
  const user = useAppStore(state => state.user);
  const workspace = useAccountWorkspace();
  const account = workspace?.account ?? user;
  const params = useLocalSearchParams();
  const colors = useThemeColors();
  if (account?.role !== 'farmer') {
    return <Text accessibilityRole="alert" style={{ color: colors.text, padding: 24 }}>Sign in as a grower to edit stock.</Text>;
  }
  return <BatchEditor key={[account.id, params.inventoryId, params.harvestCycleId].join('/')}
    params={params} workspace={workspace} />;
}

function BatchEditor({ params, workspace }) {
  const router = useRouter();
  const { inventoryId, returnTo, harvestCrop, harvestCycleId } = params;
  const { inventory, loading: fetching, error: fetchError, fetchInventory, refreshInventory, addInventoryItem,
    updateInventoryItem, deleteInventoryItem, listItemToMarket, unlistInventoryItem,
  } = useInventory(typeof inventoryId === 'string' ? inventoryId : undefined);
  const { width } = useWindowDimensions();
  const available = width - (width >= 768 ? getDesktopSidebarMetrics(width).reservedWidth : 0);
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors, available), [colors, available]);
  const harvest = !inventoryId && typeof harvestCrop === 'string' ? harvestCrop.trim().slice(0, 100) : '';
  const cycleId = harvest && typeof harvestCycleId === 'string' ? harvestCycleId : undefined;
  const [name, setName] = useState(harvest);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(() => findCropPreset(harvest)?.category ?? 'Vegetables');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('kg');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [photo, setPhoto] = useState(null);
  const [useLink, setUseLink] = useState(false);
  const [catalog, setCatalog] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const [createdDraft, setCreatedDraft] = useState(null);
  const editingItem = createdDraft ?? inventory.find(item => inventoryId
    ? item.id === inventoryId : cycleId && item.harvest_cycle_id === cycleId);
  const itemId = editingItem?.id;
  const isEditing = !!itemId;
  const listed = !!editingItem?.is_listed;
  const waitingForItem = !!((inventoryId || cycleId) && !editingItem && (inventoryId || fetching || fetchError));
  const cropKey = getCropPresetKey(name);
  const split = inventoryProceeds(price, quantity);
  const ownPhoto = !!(editingItem?.has_photo && imageUrl && editingItem.image_url === imageUrl);
  const hasImage = !!(imageUrl || photo);
  const back = () => router.canGoBack() ? router.back() : router.replace(returnTo === 'listed' ? '/inventory/listed' : '/inventory');
  const goBack = (selling = false) => workspace ? back() : router.dismissTo(selling ? '/inventory/listed' : '/inventory');

  useEffect(() => {
    if (inventoryId || cycleId) return fetchInventory();
  }, [fetchInventory, inventoryId, cycleId]);

  useEffect(() => {
    if (!editingItem) return;
    setName(editingItem.name);
    setDescription(editingItem.description || '');
    setCategory(editingItem.category);
    setQuantity(String(editingItem.quantity));
    setUnit(editingItem.unit);
    setPrice(editingItem.price_per_unit ? String(editingItem.price_per_unit) : '');
    setImageUrl(editingItem.image_url || '');
    setPhoto(null);
    setUseLink(!!editingItem.image_url && !editingItem.has_photo);
  }, [editingItem]);

  const choosePhoto = async (camera = false) => {
    setError('');
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        setError('Allow camera access or choose an existing photo.');
        return;
      }
      const options = { mediaTypes: ['images'], quality: 0.78, base64: true };
      const result = await (camera ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const base64 = asset.base64 || await readPhotoBase64(asset.uri);
      if (!base64 || base64.length > Math.ceil(5 * 1024 * 1024 / 3) * 4) {
        setError('Choose a PNG, JPEG or WebP photo up to 5 MB.');
        return;
      }
      setPhoto({ uri: asset.uri, base64 });
      setImageUrl('');
      setUseLink(false);
    } catch {
      setError('Could not read the photo. Choose a PNG, JPEG or WebP image.');
    }
  };

  const validateForm = publish => {
    let message;
    if (!name.trim()) message = 'Enter a name for this harvest.';
    else if (!/^\d+$/.test(quantity.trim()) || Number(quantity) > 1_000_000) message = 'Enter a whole quantity from 0 to 10,00,000.';
    else if ((publish || listed || price.trim()) && !inventoryPricePaise(price)) {
      message = 'Enter a selling price from ₹0.01 to ₹1,00,00,000 with up to two decimal places.';
    } else if (imageUrl.trim() && !getPublicProducePhotoUrl(imageUrl)) {
      message = 'Enter a public HTTP or HTTPS photo link or remove it.';
    }
    if (message) setError(message);
    return !message;
  };

  const handleSave = async (publish = false) => {
    if (saving.current || loading || waitingForItem || !validateForm(publish)) return;
    if (publish && Number(quantity) <= 0) { setError('Add stock before listing this item.'); return; }
    saving.current = true;
    let stockSaved = false;
    try {
      setLoading(true);
      setError('');
      const itemData = {
        name: name.trim(), description: description.trim() || null, category, quantity: Number(quantity),
        unit, price_per_unit: Number(price),
        ...(photo ? { image_base64: photo.base64 } : { image_url: getPublicProducePhotoUrl(imageUrl) }),
        ...(!isEditing && cycleId && { harvest_cycle_id: cycleId }),
      };
      const savedItem = isEditing
        ? await updateInventoryItem(itemId, itemData, editingItem.updated_at)
        : await addInventoryItem(itemData);
      stockSaved = true;
      if (publish) {
        // Keep the server's revision for retries, including an image uploaded with this save.
        setCreatedDraft(savedItem);
        await listItemToMarket(savedItem);
      }
      goBack(publish || listed);
    } catch (err) {
      const message = err.message || 'Try again in a moment.';
      setError(stockSaved && publish ? 'Stock saved. Could not list it. ' + message : message);
    } finally {
      saving.current = false;
      setLoading(false);
    }
  };

  const remove = async deleting => {
    if (!editingItem || saving.current) return;
    saving.current = true;
    setLoading(true);
    setError('');
    try {
      if (deleting) await deleteInventoryItem(itemId);
      else await unlistInventoryItem(itemId);
      goBack(deleting && listed);
    } catch (err) {
      setError(err.message || 'Could not update this batch.');
    } finally {
      saving.current = false;
      setLoading(false);
    }
  };

  const confirmRemoval = deleting => {
    const title = deleting ? 'Delete this batch?' : 'Stop selling this batch?';
    const message = deleting ? 'This removes the batch from inventory and the market. Your Plant Logs stay intact.'
      : 'The saved batch will move back to Harvested. Unsaved edits will be discarded.';
    if (Platform.OS === 'web') {
      if (window.confirm(title + '\n\n' + message)) void remove(deleting);
    } else Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: deleting ? 'Delete' : 'Stop selling', style: deleting ? 'destructive' : 'default', onPress: () => remove(deleting) },
    ]);
  };

  const field = (label, value, update, placeholder, props = {}) => <TextInput accessibilityLabel={label}
    editable={!loading} value={value} onChangeText={update} style={styles.input} placeholder={placeholder}
    placeholderTextColor={colors.textMuted} {...props} />;
  const button = (label, onPress, primary, icon) => <Pressable accessibilityRole="button" disabled={loading} onPress={onPress}
    style={({ pressed }) => [styles.button, primary && styles.primary, pressed && styles.pressed, loading && styles.disabled]}>
    {icon}<Text style={[styles.buttonLabel, primary && styles.primaryText]}>{label}</Text>
  </Pressable>;
  const heading = listed ? 'Edit listing' : isEditing ? 'Prepare to sell' : harvest ? 'Record harvest' : 'Add harvest';
  return <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" onPress={back} disabled={loading} style={styles.back}>
        <ArrowLeft size={17} color={colors.accent} />
        <Text style={styles.link}>{workspace ? 'Back' : 'Inventory'}</Text>
      </Pressable>
      {waitingForItem ? <View style={styles.panel}>
        {fetching ? <ActivityIndicator color={colors.text} /> : <>
          <Text accessibilityRole="alert" style={styles.note}>{fetchError || 'This batch is unavailable.'}</Text>
          {button('Try again', refreshInventory)}
        </>}
      </View> : <>
        <Text accessibilityRole="header" style={styles.title}>{heading}</Text>
        <Text style={styles.description}>{listed ? 'Saved changes update the market immediately.'
          : cycleId && isEditing ? 'This harvest is already in inventory. You can update it here.'
            : 'Save privately or publish your batch for customers to buy.'}</Text>
        <View style={styles.layout}>
          <View style={[styles.panel, styles.details]}>
            <View style={styles.group}>
              <View style={styles.between}>
                <Text style={styles.label}>Produce name</Text>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: catalog }}
                  onPress={() => setCatalog(!catalog)} disabled={loading} style={styles.back}>
                  <Leaf size={15} color={colors.leaf} /><Text style={styles.link}>Crop list</Text>
                  {catalog ? <ChevronUp size={16} color={colors.accent} /> : <ChevronDown size={16} color={colors.accent} />}
                </Pressable>
              </View>
              {catalog && <View style={styles.wrap}>
                {PRODUCE_PRESETS.map(preset => <Pressable key={preset.key} disabled={loading} accessibilityRole="button"
                  accessibilityState={{ selected: cropKey === preset.key }} style={styles.preset}
                  onPress={() => { setName(preset.name); setCategory(preset.category); setCatalog(false); }}>
                  <InventoryPhoto item={{ name: preset.name }} style={styles.presetPhoto} />
                  <Text style={styles.option}>{preset.name}</Text>
                </Pressable>)}
              </View>}
              {field('Produce name', name, setName, 'e.g. Sweet basil', { maxLength: 100 })}
            </View>
            <View style={styles.group}>
              <Text style={styles.label}>Category</Text>
              <Choice values={CATEGORIES} selected={category} onSelect={setCategory} disabled={loading} styles={styles} />
            </View>
            <View style={styles.group}>
              <Text style={styles.label}>Selling unit</Text>
              <Choice values={UNITS} selected={unit} onSelect={setUnit} disabled={loading} styles={styles} />
            </View>
            <View style={styles.row}>
              <View style={[styles.group, styles.formField]}>
                <Text style={styles.label}>Quantity ({unit})</Text>
                {field('Quantity', quantity, setQuantity, '0', { keyboardType: 'number-pad', maxLength: 7 })}
              </View>
              <View style={[styles.group, styles.formField]}>
                <Text style={styles.label}>Price per {unit} (₹)</Text>
                {field('Selling price', price, setPrice, listed ? '0.00' : 'Set now or later', { keyboardType: 'decimal-pad', maxLength: 11 })}
              </View>
            </View>
            <View style={styles.group}>
              <Text style={styles.label}>Description <Text style={styles.note}>(optional)</Text></Text>
              {field('Description', description, setDescription, 'Describe freshness, size or packaging…',
                { multiline: true, maxLength: 2000, style: [styles.input, styles.area] })}
            </View>
          </View>
          <View style={[styles.panel, styles.preview]}>
            <Text style={styles.subheading} accessibilityRole="header">Market preview</Text>
            <View style={styles.group}>
              {hasImage || name.trim() ? <InventoryPhoto previewUri={photo?.uri} style={styles.cover}
                item={{ ...editingItem, name, category, has_photo: ownPhoto, image_url: imageUrl }} /> :
                <View style={[styles.cover, styles.blank]}><ImagePlus size={34} color={colors.textMuted} />
                  <Text style={styles.note}>Choose a photo or enter a crop name</Text></View>}
              <View style={styles.between}>
                <Text style={styles.previewName} numberOfLines={2}>{name.trim() || 'Your produce'}</Text>
                <Text style={styles.previewPrice}>{inventoryPricePaise(price) ? inventoryMoney(Number(price)) + ' / ' + unit : 'Price not set'}</Text>
              </View>
              {!!description.trim() && <Text style={styles.note} numberOfLines={2}>{description.trim()}</Text>}
            </View>
            <View style={styles.group}>
              <View style={styles.wrap}>
                {button(hasImage ? 'Replace photo' : 'Add photo', () => choosePhoto(), false, <ImagePlus size={17} color={colors.text} />)}
                {Platform.OS !== 'web' && button('Camera', () => choosePhoto(true), false, <Camera size={17} color={colors.text} />)}
                {hasImage ? button('Remove', () => { setPhoto(null); setImageUrl(''); setUseLink(false); })
                  : button(useLink ? 'Hide link' : 'Use link', () => setUseLink(!useLink))}
              </View>
              {useLink && field('Photo link', imageUrl, setImageUrl, 'https://…', { autoCapitalize: 'none', maxLength: 2048 })}
              <Text style={styles.note}>{hasImage ? 'Customers see this photo when you publish.' : 'The catalog photo is used until you add your own.'}</Text>
            </View>
            <View style={styles.estimate}>
              <Text style={styles.label}>If all stock sells online</Text>
              <View style={styles.between}><Text style={styles.note}>Sales</Text><Text style={styles.amount}>{split ? inventoryMoney(split.value) : '—'}</Text></View>
              <View style={styles.between}><Text style={styles.note}>HyGrow & delivery (20%)</Text><Text style={styles.amount}>{split ? inventoryMoney(split.platform) : '—'}</Text></View>
              <View style={styles.between}><Text style={styles.label}>Your share (80%)</Text>
                <Text style={styles.share}>{split ? inventoryMoney(split.grower) : '—'}</Text></View>
            </View>
            {loading && <ActivityIndicator color={colors.accent} />}
            <View style={styles.group}>
              {listed ? <>
                {button('Save changes', () => handleSave(), true)}
                {button('Stop selling', () => confirmRemoval(false))}
              </> : <>
                {button('Publish to market', () => handleSave(true), true, <ArrowRight size={17} color={colors.actionText} />)}
                {button('Save to Harvested', () => handleSave())}
              </>}
              {listed && Number(quantity) === 0 && <Text style={styles.note}>Customers won’t see a batch with zero stock.</Text>}
              {!listed && <Text style={styles.note}>Only publish when you have stock and a selling price.</Text>}
            </View>
          </View>
        </View>
        {isEditing && <Pressable disabled={loading} accessibilityRole="button" style={styles.delete} onPress={() => confirmRemoval(true)}>
          <Trash2 size={17} color={colors.danger} /><Text style={styles.danger}>Delete batch</Text>
        </Pressable>}
      </>}
    </ScrollView>
    <FloatingNotice message={error} onDismiss={() => setError('')} />
  </KeyboardAvoidingView>;
}

const createStyles = (c, width = 1024) => {
  const wide = width >= 930;
  const narrow = width < 530;
  const line = { flexDirection: 'row', alignItems: 'center', gap: 8 };
  const note = { fontSize: 13, lineHeight: 19, color: c.textMuted, flexShrink: 1 };
  const strong = { fontSize: 15, lineHeight: 21, fontWeight: '700', color: c.text, flexShrink: 1 };
  const buttonLabel = { ...buttonLabelAlignment, ...strong, fontSize: 14 };
  return StyleSheet.create({
    container: { flex: 1 },
    content: { width: '100%', maxWidth: wide ? 1130 : 720, alignSelf: 'center', padding: narrow ? 14 : 24, paddingTop: 10, paddingBottom: 80 },
    layout: { flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: wide ? 'flex-start' : 'stretch' },
    details: { flex: wide ? 1 : undefined, paddingTop: 10 },
    preview: { width: wide ? '40%' : '100%', gap: 15 },
    panel: { backgroundColor: c.surface, padding: narrow ? 15 : 22, borderWidth: 1, borderColor: c.border, borderRadius: 16, gap: 20, minWidth: 0 },
    title: { ...typography.h1, color: c.text, marginTop: 4 },
    description: { ...note, fontSize: 15, lineHeight: 22, marginVertical: 6, marginBottom: 18 },
    subheading: { ...typography.h1, color: c.text, fontSize: 22, lineHeight: 26 },
    back: { ...line, alignSelf: 'flex-start', minHeight: 44, gap: 6 },
    link: { ...buttonLabel, color: c.accent },
    group: { gap: 8, minWidth: 0 },
    between: { ...line, justifyContent: 'space-between', flexWrap: 'wrap' },
    wrap: { ...line, flexWrap: 'wrap', gap: 7 },
    row: { flexDirection: narrow ? 'column' : 'row', gap: 15 },
    formField: narrow ? { flexBasis: 'auto', flexGrow: 0, flexShrink: 0, width: '100%' } : { flex: 1 },
    label: strong, note,
    input: { color: c.text, backgroundColor: c.surfaceMuted, fontSize: 16, lineHeight: 22, minHeight: 48,
      minWidth: 0, borderWidth: 1, borderColor: c.borderStrong, borderRadius: 10, paddingHorizontal: 13, paddingVertical: 11 },
    area: { minHeight: 93, textAlignVertical: 'top' },
    choice: { alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 44, paddingHorizontal: 12, paddingVertical: 9,
      borderColor: c.border, borderWidth: 1, borderRadius: 10 },
    chosen: { backgroundColor: c.action, borderColor: c.action },
    option: { ...buttonLabel, fontSize: 13, fontWeight: '600' },
    chosenLabel: { color: c.actionText },
    preset: { ...line, flexGrow: 1, padding: 6, paddingRight: 10, backgroundColor: c.surfaceLight, borderRadius: 10, maxWidth: '100%' },
    presetPhoto: { width: 38, height: 38, borderRadius: 7 },
    cover: { width: '100%', height: narrow ? 165 : 182, backgroundColor: c.surfaceLight, borderRadius: 11 },
    blank: { gap: 10, justifyContent: 'center', alignItems: 'center', padding: 15 },
    previewName: { ...strong, fontSize: 18, lineHeight: 25 },
    previewPrice: { ...strong, fontSize: 16, color: c.accent },
    estimate: { gap: 7, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 15 },
    share: { ...strong, fontSize: 20, lineHeight: 26, color: c.success },
    amount: { ...note, color: c.textSecondary, fontVariant: ['tabular-nums'] },
    button: { ...line, flexGrow: 1, justifyContent: 'center', minHeight: 46, paddingHorizontal: 12, paddingVertical: 11,
      borderWidth: 1, borderColor: c.border, borderRadius: 11, backgroundColor: c.surface },
    primary: { backgroundColor: c.action, borderColor: c.action },
    primaryText: { color: c.actionText },
    buttonLabel,
    delete: { ...line, minHeight: 48, marginTop: 14, alignSelf: 'flex-start' },
    danger: { ...buttonLabel, color: c.danger },
    disabled: { opacity: 0.55 },
    pressed: { opacity: 0.78 },
  });
};
