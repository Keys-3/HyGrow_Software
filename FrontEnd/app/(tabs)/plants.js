import SkeletonLoader from '../../src/components/SkeletonLoader';
import { SENSOR_CONFIG } from '../../src/utils/constants';
import { downloadLogCsv, downloadLogArchive } from '../../src/services/logCsvDownload';
import { getCropPresetKey, getPlantTargets, validateThresholdPolicy, getFarmDateString } from '../../src/utils/plantThresholds';
import { getExpectedCropDays } from '../../src/utils/cropStages';
import { getCropImage } from '../../src/utils/cropImages';
import { resolveSensorDeviceId } from '../../src/utils/deviceAssignment';
import { exportLogPhotoDataUri } from '../../src/services/plantLogPhotos';
import CustomAlert from '../../src/components/CustomAlert';
import SafeImage from '../../src/components/SafeImage';
import PlantEvidenceWorkspace, { PlantLogsHeading } from '../../src/components/PlantEvidenceWorkspace';
import CropPicker from '../../src/components/CropPicker';
import { DeviceCropWorkspace } from '../../src/components/DeviceCropWorkspace';
import React, { useEffect, useState, useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import {
  ArrowLeft,
  Camera,
  Image as ImageIcon,
  Plus,
  X,
  Calendar,
  Clock,
  Thermometer,
  Droplets,
  Sun,
  Activity,
  Trash2,
  CheckCircle2,
  Search,
  Filter,
  Layers,
  Sparkles,
  Info,
  Database,
  ArrowUpDown,
  Check,
  Sprout,
  ChevronRight,
  AlertTriangle,
  Download,
  RefreshCw,
  Sliders,
  Cpu,
  FileText,
  Share2,
  Edit3,
} from 'lucide-react-native';
import { usePlantProfiles } from '../../src/hooks/usePlantProfiles';
import { useThemeColors, borderRadius, spacing } from '../../src/theme/theme';
import AtmosphericBackground from '../../src/components/AtmosphericBackground';
import { PressableScale } from '../../src/components/PressableScale';
import { getSeasonForDate } from '../../src/utils/season';
import { filterPlantDailyLogs } from '../../src/utils/plantProfileData';
import { DEFAULT_SENSOR_SETS, getAssignedSensorSetForPlant } from '../../src/utils/sensorSets';
import { getLocalDateString } from '../../src/utils/dailySensorAveraging';
import { getVisibleSensorKeys } from '../../src/utils/telemetry';
import useSensorData from '../../src/hooks/useSensorData';
import useAppStore from '../../src/store/useAppStore';

const loadPlantLogExport = () => import('../../src/utils/plantLogExport');

const LOG_METRICS = [
  { key: 'temperature', label: 'Air Temperature', short: 'Air Temp', icon: Thermometer, color: '#EF4444', unit: '°C', decimals: 1, scale: 2.8, offset: 15 },
  { key: 'humidity', label: 'Relative Humidity', short: 'Humidity', icon: Droplets, color: '#3B82F6', unit: '%', decimals: 0, scale: 0.9, offset: 40 },
  { key: 'ph', label: 'Nutrient pH', short: 'pH', icon: Sparkles, color: '#10B981', unit: '', decimals: 2, scale: 18, offset: 5 },
  { key: 'tds', label: 'Total Dissolved Solids', short: 'TDS', icon: Activity, color: '#8B5CF6', unit: 'ppm', decimals: 0, scale: 0.05, offset: 0 },
  { key: 'waterTemp', label: 'Reservoir Temperature', short: 'Water Temp', icon: Droplets, color: '#06B6D4', unit: '°C', decimals: 1, scale: 2.8, offset: 15 },
  { key: 'waterLevel', label: 'Reservoir Water Level', short: 'Water Level', icon: Layers, color: '#14B8A6', unit: '%', decimals: 0, scale: 0.36, offset: 0 },
  { key: 'lightIntensity', label: 'Light Intensity', short: 'Light', icon: Sun, color: '#FBBF24', unit: 'lx', decimals: 0, scale: 0.002, offset: 0 },
  { key: 'vpd', label: 'Vapor Pressure Deficit', short: 'VPD', icon: Activity, color: '#EC4899', unit: 'kPa', decimals: 2, scale: 22, offset: 0 },
];
const isMeasured = (value) => typeof value === 'number' && Number.isFinite(value);
const formatLogReading = (value, metric) => isMeasured(value)
  ? value.toFixed(metric.decimals) + (metric.unit ? ' ' + metric.unit : '')
  : '—';
const formatLogRange = (min, max, metric) => isMeasured(min) && isMeasured(max)
  ? formatLogReading(min, metric) + ' – ' + formatLogReading(max, metric)
  : '—';
const GROWTH_STAGES = ['Seedling', 'Vegetative', 'Flowering', 'Fruiting', 'Harvest Ready'];

const TIME_RANGES = [
  { id: '7d', label: 'Past 7 Days' },
  { id: '30d', label: 'Past 30 Days' },
  { id: '90d', label: 'Past 90 Days' },
  { id: '180d', label: 'Past 6 Months' },
  { id: '365d', label: 'All records' },
];

export default function PlantLogsRoute() {
  return <DeviceCropWorkspace fallback={<PlantPhotosScreen />} />;
}

function PlantPhotosScreen() {
  const { width } = useWindowDimensions();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors, width), [themeColors, width]);
  const { view } = useLocalSearchParams();

  const sensorPreferences = useAppStore(state => state.farmerFeatures.sensors);
  const trendsEnabled = useAppStore(state => state.user?.role === 'admin' || state.farmerFeatures.analytics.enabled);

  const [appAlert, setAppAlert] = useState({ visible: false, title: '', message: '', buttons: [] });
  const dismissAlert = () => setAppAlert((previous) => ({ ...previous, visible: false }));
  const showAlert = (title, message, buttons = []) => setAppAlert({
    visible: true, title, message,
    buttons: (buttons.length ? buttons : [{ text: 'OK' }]).map((button) => ({
      ...button,
      onPress: () => { dismissAlert(); button.onPress?.(); },
    })),
  });

  const [selectedPlantId, setSelectedPlantId] = useState(null);
  const [showCropList, setShowCropList] = useState(false);
  const [cropPickerOpen, setCropPickerOpen] = useState(false);
  const [showDetailedRecords, setShowDetailedRecords] = useState(false);
  const [evidencePeriod, setEvidencePeriod] = useState(view === 'trends' ? 'live' : '7d');
  const [savedEvidenceDate, setSavedEvidenceDate] = useState(null);

  // Dedicated Plant Profiles & 1-Year Day-wise Telemetry Hook
  const {
    dailyLogger,
    sensorPlant,
    sensorSets,
    profiles,
    activePlantId,
    setActivePlantId,
    activePlantDailyLogs,
    activePlantGrowthPhotos,
    activePlantStats,
    loading,
    syncing,
    addGrowthPhotoToPlant,
    editGrowthPhoto,
    assignSensorSetToPlant,
    deleteDailyLog,
    deleteEntirePlantHistory,
    deletePlantProfileEntirely,
    updatePlantProfile,
    addNewPlantProfile,
    fetchLogsFromDatabase,
    seedProfilesToDatabase,
  } = usePlantProfiles();

  useEffect(() => {
    if (view === 'trends' && trendsEnabled) setEvidencePeriod('live');
  }, [view, trendsEnabled]);

  useEffect(() => {
    if (showCropList || profiles.some(profile => profile.id === selectedPlantId)) return;
    const initial = profiles.find(profile => profile.id === activePlantId) || profiles[0];
    if (!initial) return;
    if (activePlantId !== initial.id) setActivePlantId(initial.id);
    setSelectedPlantId(initial.id);
  }, [activePlantId, profiles, selectedPlantId, setActivePlantId, showCropList]);

  // Search query for the main list of plant items
  const [plantListSearch, setPlantListSearch] = useState('');
  const [plantGridWidth, setPlantGridWidth] = useState(0);

  const [formAutoTargets, setFormAutoTargets] = useState(true);
  const [formDayStart, setFormDayStart] = useState('6');
  const [formNightStart, setFormNightStart] = useState('18');
  const [formTimeZone, setFormTimeZone] = useState('Asia/Kolkata');
  const [formNightTargets, setFormNightTargets] = useState({});
  const [formDayExtras, setFormDayExtras] = useState({});
  const [exportingCsv, setExportingCsv] = useState(false);
  // Edit & Add Plant Modal State
  const [editPlantModalVisible, setEditPlantModalVisible] = useState(false);
  const [isCreatingNewPlant, setIsCreatingNewPlant] = useState(false);
  const [editingPlantId, setEditingPlantId] = useState(null);
  const [formPlantName, setFormPlantName] = useState('');
  const [formCropChoice, setFormCropChoice] = useState(null);
  const [formVariety, setFormVariety] = useState('');
  const [formCategory, setFormCategory] = useState('Leafy Greens');
  const [formZone, setFormZone] = useState('Zone A (Bench 1-4)');
  const [formZoneId, setFormZoneId] = useState('zone-a');
  const [formGrowingSystem, setFormGrowingSystem] = useState('Hydroponic System');
  const [formSensorSetId, setFormSensorSetId] = useState('');
  const [formCurrentStage, setFormCurrentStage] = useState('Seedling');
  const [formPlantingDate, setFormPlantingDate] = useState('');
  const [formHarvestCycleDays, setFormHarvestCycleDays] = useState('30');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formTempMin, setFormTempMin] = useState('20');
  const [formTempMax, setFormTempMax] = useState('26');
  const [formHumMin, setFormHumMin] = useState('55');
  const [formHumMax, setFormHumMax] = useState('70');
  const [formPhMin, setFormPhMin] = useState('5.6');
  const [formPhMax, setFormPhMax] = useState('6.4');
  const [formWaterMin, setFormWaterMin] = useState('18');
  const [formWaterMax, setFormWaterMax] = useState('22');
  const [isSavingPlant, setIsSavingPlant] = useState(false);
  const [isRestoringDatabase, setIsRestoringDatabase] = useState(false);
  const assignmentState = useAppStore.getState();
  const assignableSets = sensorSets.filter(set => resolveSensorDeviceId(assignmentState, assignmentState.user?.id, set.id));
  const formAssignedSet = assignableSets.find(set => set.id === formSensorSetId);

  // Active opened plant profile object
  const openedPlant = useMemo(() => {
    if (!selectedPlantId) return null;
    return profiles.find((p) => p.id === selectedPlantId) || null;
  }, [profiles, selectedPlantId]);

  const assignedSensorSet = useMemo(() => {
    if (!openedPlant) return sensorSets[0] || DEFAULT_SENSOR_SETS[0];
    return getAssignedSensorSetForPlant(openedPlant.id, openedPlant.sensorSetId, sensorSets);
  }, [openedPlant, sensorSets]);
  const plantTelemetry = useSensorData(assignedSensorSet?.id);
  const hardware = plantTelemetry.deviceId && plantTelemetry.current?.deviceId === plantTelemetry.deviceId
    ? plantTelemetry.current : null;
  const visibleSensorKeys = getVisibleSensorKeys(hardware, sensorPreferences);
  const visibleMetrics = LOG_METRICS.filter(({ key }) => visibleSensorKeys.includes(key));
  const showCompliance = visibleMetrics.length === LOG_METRICS.length;
  const getExportKeys = () => getVisibleSensorKeys(hardware, useAppStore.getState().farmerFeatures.sensors);

  const recent7Days = useMemo(() => {
    return activePlantDailyLogs.slice(0, 7).reverse();
  }, [activePlantDailyLogs]);

  // Reassign sensor set modal
  const [reassignModalVisible, setReassignModalVisible] = useState(false);
  const [selectedSetToAssign, setSelectedSetToAssign] = useState('set-main');
  const [isAssigningSet, setIsAssigningSet] = useState(false);

  // CSV Export Modal
  const [csvSensorScope, setCsvSensorScope] = useState(null);
  const sensorScope = visibleSensorKeys.join(',');
  const csvModalVisible = csvSensorScope === sensorScope;
  const [csvTextContent, setCsvTextContent] = useState('');
  const [csvArchive, setCsvArchive] = useState(null);
  function closeCsvModal() {
    setCsvSensorScope(null);
    setCsvTextContent('');
    setCsvArchive(null);
  }
  useEffect(() => {
    if (csvSensorScope !== null && csvSensorScope !== sensorScope) closeCsvModal();
  }, [csvSensorScope, sensorScope]);

  // Action busy states
  const [isFetchingSinglePlant, setIsFetchingSinglePlant] = useState(false);

  // Day-wise filtering state
  const [dayTimeRange, setDayTimeRange] = useState('365d');
  const [onlyDaysWithPhotos, setOnlyDaysWithPhotos] = useState(false);
  const [dayStageFilter, setDayStageFilter] = useState('All');
  const [daySearchQuery, setDaySearchQuery] = useState('');
  const [visibleDaysCount, setVisibleDaysCount] = useState(30);

  // Upload modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [targetPlantId, setTargetPlantId] = useState('');
  const [targetDateString, setTargetDateString] = useState('');
  const [selectedImage, setSelectedImage] = useState(null); // { uri, base64 }
  const [stage, setStage] = useState('Vegetative');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);

  // Detailed inspect modal state (photo or daily telemetry)
  const [inspectItem, setInspectItem] = useState(null);
  const [editingPhoto, setEditingPhoto] = useState(null);
  const [downloadingDay, setDownloadingDay] = useState(null);

  // Open the dedicated day-wise log record page for a specific plant item
  const handleOpenPlantRecord = (plantId) => {
    setShowCropList(false);
    setCropPickerOpen(false);
    setShowDetailedRecords(false);
    setSavedEvidenceDate(null);
    setActivePlantId(plantId);
    setSelectedPlantId(plantId);
    setVisibleDaysCount(30);
    setOnlyDaysWithPhotos(false);
    setDayStageFilter('All');
    setDaySearchQuery('');
  };

  // Back button to return to all plant items
  const handleBackToPlantsList = () => {
    setShowCropList(true);
    setShowDetailedRecords(false);
    setSelectedPlantId(null);
  };

  // Open upload modal for a plant, optionally pre-binding to a specific day/date
  const handleOpenUploadModal = (plantId, dateStr = null, initialStage = 'Vegetative') => {
    setEditingPhoto(null);
    setTargetPlantId(plantId || activePlantId);
    const target = profiles.find(plant => plant.id === (plantId || activePlantId));
    setTargetDateString(dateStr || getFarmDateString(new Date(), target?.thresholdPolicy?.timeZone));
    setStage(initialStage);
    setSelectedImage(null);
    setNotes('');
    setModalVisible(true);
  };

  const handleEditPhoto = (photo) => {
    setInspectItem(null); setEditingPhoto(photo); setTargetPlantId(photo.plantId);
    setTargetDateString(photo.dateString || photo.timestamp.slice(0, 10)); setStage(photo.stage || 'Vegetative');
    setNotes(photo.notes || ''); setSelectedImage({ uri: photo.imageUrl }); setModalVisible(true);
  };
  const handleDownloadDay = async (dayLog) => {
    if (!openedPlant || downloadingDay) return;
    setDownloadingDay(dayLog.id);
    try {
      const photos = {};
      for (const photo of dayLog.photos || []) {
        if (photo.imageUrl && !photos[photo.imageUrl] && (photo.imageUrl.startsWith('hygrow-photo:') || photo.imageUrl.startsWith('data:image/'))) photos[photo.imageUrl] = await exportLogPhotoDataUri(photo.imageUrl);
      }
      const { buildPlantLogExport } = await loadPlantLogExport();
      const exported = buildPlantLogExport(openedPlant, [dayLog], photos, getExportKeys());
      await downloadLogArchive(openedPlant.id + '_' + dayLog.dateString + '_record.zip', exported.archive);
    } catch (error) { showAlert('Download Failed', error.message || 'Could not download this day.'); }
    finally { setDownloadingDay(null); }
  };

  // Gallery picker
  const handlePickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.75,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        const asset = result.assets[0];
        setSelectedImage({
          uri: asset.uri,
          base64: asset.base64,
          mimeType: asset.mimeType || 'image/jpeg',
        });
      }
    } catch (e) {
      console.warn('Gallery pick error:', e);
      showAlert('Image Selection Failed', 'Could not open image library.');
    }
  };

  // Camera capture
  const handleTakePhoto = async () => {
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          showAlert('Permission Denied', 'Camera permission is required to capture photos.');
          return;
        }
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.75,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        const asset = result.assets[0];
        setSelectedImage({
          uri: asset.uri,
          base64: asset.base64,
          mimeType: asset.mimeType || 'image/jpeg',
        });
      }
    } catch (e) {
      console.warn('Camera capture error:', e);
      showAlert('Camera Error', 'Could not access the camera device.');
    }
  };

  // Save growth photo attached to the selected day
  const handleSaveGrowthPhoto = async () => {
    try {
      const date = new Date(`${targetDateString}T12:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDateString) || Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== targetDateString) {
        throw new Error('Enter a valid log date in YYYY-MM-DD format.');
      }
      setUploading(true);
      const target = profiles.find(plant => plant.id === targetPlantId);
      const now = new Date();
      const timestampToSave = targetDateString === getFarmDateString(now, target?.thresholdPolicy?.timeZone) ? now.toISOString() : date.toISOString();

      const replacement = selectedImage?.uri && selectedImage.uri !== editingPhoto?.imageUrl ? selectedImage : null;
      if (editingPhoto) await editGrowthPhoto(editingPhoto.id, { imageUrl: replacement?.uri, imageBase64: replacement?.base64, imageMimeType: replacement?.mimeType, notes: notes.trim(), stage });
      else await addGrowthPhotoToPlant({
        plantId: targetPlantId,
        stage,
        imageUrl: selectedImage?.uri,
        imageBase64: selectedImage?.base64,
        imageMimeType: selectedImage?.mimeType,
        notes: notes.trim(),
        readings: targetPlantId === sensorPlant.id && !dailyLogger.isOffline &&
          targetDateString === dailyLogger.todayDateString ? dailyLogger.liveReading : undefined,
        timestamp: timestampToSave,
        dateString: targetDateString,
      });

      if (targetPlantId === selectedPlantId) {
        if (evidencePeriod === 'live' || (evidencePeriod !== '365d' && Date.now() - date.getTime() > Number.parseInt(evidencePeriod, 10) * 86400000)) setEvidencePeriod('365d');
        setSavedEvidenceDate(targetDateString);
      }
      setSelectedImage(null);
      setNotes('');
      setModalVisible(false);

      const targetPlant = profiles.find((p) => p.id === targetPlantId);
      const msg = `Saved ${targetPlant?.name || 'plant'} log for ${targetDateString || 'today'}.`;

        showAlert('Log Saved', msg);

    } catch (e) {
      showAlert('Save Error', e.message || 'Failed to save the plant log.');
    } finally {
      setUploading(false);
    }
  };

  // Database sync
  const handleSyncDatabaseClick = async () => {
    const doSync = async () => {
      try {
        const result = await seedProfilesToDatabase();
        const msg = `Successfully synced ${result.count} plant profiles and ${result.records} recorded daily logs into Firestore database!`;

          showAlert('Database Sync Complete', msg);

      } catch (err) {
        const errMsg = err?.message || 'Failed to sync plant logs to database.';

          showAlert('Sync Failed', errMsg);

      }
    };



    showAlert(
      'Sync Database',
      'Store all plant profiles and recorded sensor telemetry in your database?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sync', onPress: doSync },
      ]
    );
  };

  // Store today's computed daily average to Firestore
  const handleSyncTodayAverage = async () => {
    try {
      const record = await dailyLogger.syncTodayToFirestore();
      const msg = record.isFirestoreSynced
        ? `${record.sampleCount} samples synced for ${record.dateString}.`
        : 'Saved on this device. It will sync when you reconnect.';

        showAlert('Daily Average Stored', msg);

    } catch (err) {
      const errMsg = err?.message || 'Failed to sync daily average to Firestore.';

        showAlert('Sync Failed', errMsg);

    }
  };

  // 1. Fetch sensor data & create today's log for the opened plant (Single-Plant Action)
  const handleFetchTodayLogForOpenedPlant = async () => {
    if (!openedPlant) return;
    try {
      setIsFetchingSinglePlant(true);
      if (openedPlant.id !== sensorPlant.id) throw new Error('Wait for this plant’s sensor set to load.');
      const record = await dailyLogger.syncTodayToFirestore();
      const msg = record.isFirestoreSynced
        ? `Readings for ${openedPlant.name} synced for ${record.dateString}.`
        : 'Saved on this device. It will sync when you reconnect.';

        showAlert("Today's Log Updated", msg);

    } catch (err) {
      const errMsg = err?.message || 'Failed to fetch sensor data.';

        showAlert('Fetch Failed', errMsg);

    } finally {
      setIsFetchingSinglePlant(false);
    }
  };

  // 3. Reassign sensor set to plant with historical immutability notice
  const handleConfirmReassignSensorSet = async () => {
    if (!openedPlant) return;
    try {
      setIsAssigningSet(true);
      const ok = await assignSensorSetToPlant(openedPlant.id, selectedSetToAssign);
      if (ok) {
        const newSet = sensorSets.find((s) => s.id === selectedSetToAssign);
        const msg = `${openedPlant.name} reassigned to ${newSet?.name} (${newSet?.zone}).\n\nNotice: Historical daily records permanently preserve their original recorded sensor sets.`;

          showAlert('Sensor Set Reassigned', msg);

        setReassignModalVisible(false);
      }
    } catch (err) {
      showAlert('Reassignment Failed', err?.message || 'Could not reassign sensor set.');
    } finally {
      setIsAssigningSet(false);
    }
  };

  // 4. Delete single day log from Firestore & local state
  const handleDeleteDayLog = (dayLog) => {
    const doDelete = async () => {
      try {
        await deleteDailyLog(openedPlant.id, dayLog.dateString, dayLog.id);
        const msg = `Day ${dayLog.dayNumber} (${dayLog.formattedDate}) log deleted from database.`;

          showAlert('Log Deleted', msg);

      } catch (err) {
        showAlert('Delete Failed', err?.message || 'Could not delete daily log.');
      }
    };



    showAlert(
      'Delete Daily Log',
      `Delete daily log for ${dayLog.formattedDate}? This removes its Firestore record.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: doDelete },
      ]
    );
  };

  // 5. Delete entire crop history
  const handleDeleteEntireCropHistory = () => {
    if (!openedPlant) return;
    const doWipe = async () => {
      try {
        await deleteEntirePlantHistory(openedPlant.id);
        const msg = `All recorded daily logs and canopy photos for ${openedPlant.name} have been deleted from the database.`;

          showAlert('Crop History Wiped', msg);

        setSelectedPlantId(null);
      } catch (err) {
        showAlert('Wipe Failed', err?.message || 'Could not delete crop history.');
      }
    };



    showAlert(
      'Delete Entire Crop History',
      `Permanently delete all recorded daily logs and canopy photos for ${openedPlant.name}? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete All History', style: 'destructive', onPress: doWipe },
      ]
    );
  };

  // 6. Open edit plant modal
  const handleOpenEditPlantModal = (plant) => {
    setFormAutoTargets(plant.thresholdPolicy?.mode !== 'manual');
    setFormDayStart(String(plant.thresholdPolicy?.dayStartHour ?? 6));
    setFormNightStart(String(plant.thresholdPolicy?.nightStartHour ?? 18));
    setFormTimeZone(plant.thresholdPolicy?.timeZone || 'Asia/Kolkata');
    setFormNightTargets(plant.thresholdPolicy?.night || {});
    setFormDayExtras(plant.thresholdPolicy?.day || {});
    setIsCreatingNewPlant(false);
    setEditingPlantId(plant.id);
    setFormPlantName(plant.name || '');
    setFormCropChoice(getCropPresetKey(plant.name || '') ?? 'custom');
    setFormVariety(plant.variety || '');
    setFormCategory(plant.category || 'Leafy Greens');
    setFormZone(plant.zone || 'Zone A');
    setFormZoneId(plant.zoneId || 'zone-a');
    setFormGrowingSystem(plant.growingSystem || 'Hydroponic System');
    setFormSensorSetId(plant.sensorSetId || '');
    setFormCurrentStage(plant.currentStage || 'Seedling');
    setFormPlantingDate((plant.plantingDate || new Date().toISOString()).slice(0, 10));
    setFormHarvestCycleDays(String(plant.harvestCycleDays || 30));
    setFormImageUrl(plant.imageUrl || '');
    setFormNotes(plant.notes || '');
    setFormTempMin(String(plant.optimalThresholds?.temperature?.min ?? 20));
    setFormTempMax(String(plant.optimalThresholds?.temperature?.max ?? 26));
    setFormHumMin(String(plant.optimalThresholds?.humidity?.min ?? 55));
    setFormHumMax(String(plant.optimalThresholds?.humidity?.max ?? 70));
    setFormPhMin(String(plant.optimalThresholds?.ph?.min ?? 5.6));
    setFormPhMax(String(plant.optimalThresholds?.ph?.max ?? 6.4));
    setFormWaterMin(String(plant.optimalThresholds?.waterTemp?.min ?? 18));
    setFormWaterMax(String(plant.optimalThresholds?.waterTemp?.max ?? 22));
    setEditPlantModalVisible(true);
  };

  const selectFormSensorSet = (set) => {
    setFormSensorSetId(set?.id || '');
    setFormZone(set?.zone || '');
    setFormZoneId(set?.zoneId || '');
    setFormGrowingSystem(set?.growingSystem || 'Hydroponic System');
  };

  const chooseFormCrop = (choice, name) => {
    setFormCropChoice(choice);
    setFormPlantName(name);
    setFormVariety('');
    setFormCategory(choice === 'basil' ? 'Herbs' : choice === 'strawberry' ? 'Fruits'
      : choice === 'tomato' || choice === 'pepper' ? 'Vegetables' : 'Leafy Greens');
    if (isCreatingNewPlant) setFormHarvestCycleDays(String(getExpectedCropDays(name) ?? 30));
  };

  // 7. Open add new plant modal
  const handleOpenAddPlantModal = () => {
    const set = assignableSets.find(item => item.id === assignmentState.activeSensorSetId) ?? assignableSets[0];
    const timeZone = set?.thresholdPolicy?.timeZone ?? 'Asia/Kolkata';
    setFormAutoTargets(true); setFormDayStart('6'); setFormNightStart('18'); setFormTimeZone(timeZone); setFormNightTargets({}); setFormDayExtras({});
    setIsCreatingNewPlant(true);
    setEditingPlantId(`plant-${Date.now()}`);
    setFormCropChoice(null);
    setFormPlantName('');
    setFormVariety('');
    setFormCategory('Leafy Greens');
    selectFormSensorSet(set);
    setFormCurrentStage('Seedling');
    setFormPlantingDate(getFarmDateString(new Date(), timeZone));
    setFormHarvestCycleDays('30');
    setFormImageUrl('');
    setFormNotes('');
    setFormTempMin('20');
    setFormTempMax('26');
    setFormHumMin('55');
    setFormHumMax('70');
    setFormPhMin('5.6');
    setFormPhMax('6.4');
    setFormWaterMin('18');
    setFormWaterMax('22');
    setEditPlantModalVisible(true);
  };

  // 8. Save edited plant or create new plant
  const handleSavePlant = async () => {
    if (!formCropChoice || !formPlantName.trim()) {
      showAlert('Choose a crop', 'Select a crop from the list or enter a custom name.');
      return;
    }
    const state = useAppStore.getState();
    const assigned = state.sensorSets.find(set => set.id === formSensorSetId);
    if (!assigned || (isCreatingNewPlant && !resolveSensorDeviceId(state, state.user?.id, assigned.id))) {
      showAlert('Choose a device', 'Assign this crop to a sensor set connected to a device.');
      return;
    }
    const cycle = parseInt(formHarvestCycleDays, 10);
    if (isNaN(cycle) || cycle <= 0) {
      showAlert('Validation Error', 'Harvest cycle days must be a positive number.');
      return;
    }

    setIsSavingPlant(true);
    try {
      const thresholds = {
        temperature: { min: parseFloat(formTempMin), max: parseFloat(formTempMax) },
        humidity: { min: parseFloat(formHumMin), max: parseFloat(formHumMax) },
        ph: { min: parseFloat(formPhMin), max: parseFloat(formPhMax) },
        waterTemp: { min: parseFloat(formWaterMin), max: parseFloat(formWaterMax) },
      };

      const automatic = getPlantTargets({ name: formPlantName, variety: formVariety, category: formCategory });
      const night = Object.fromEntries(Object.entries(automatic.night).map(([key, limits]) => [key, {
        min: Number(formNightTargets[key]?.min ?? limits.min), max: Number(formNightTargets[key]?.max ?? limits.max),
      }]));
      const manualDay = { ...thresholds, ...Object.fromEntries(['tds', 'waterLevel', 'lightIntensity', 'vpd'].map((key) => [key, { min: Number(formDayExtras[key]?.min ?? automatic.day[key].min), max: Number(formDayExtras[key]?.max ?? automatic.day[key].max) }])) };
      const thresholdPolicy = { mode: formAutoTargets ? 'automatic' : 'manual', dayStartHour: Number(formDayStart),
        nightStartHour: Number(formNightStart), timeZone: formTimeZone.trim(), day: formAutoTargets ? automatic.day : manualDay, night };
      validateThresholdPolicy(thresholdPolicy);
      const plantPayload = {
        name: formPlantName.trim(),
        variety: formVariety.trim(),
        category: formCategory.trim() || 'Leafy Greens',
        zone: formZone.trim() || assigned.zone,
        zoneId: formZoneId || assigned.zoneId || '',
        growingSystem: formGrowingSystem.trim() || assigned.growingSystem || 'Hydroponic System',
        sensorSetId: assigned.id,
        ...(assigned.sensorIds && { sensorIds: assigned.sensorIds }),
        currentStage: formCurrentStage || 'Seedling',
        plantingDate: new Date(`${formPlantingDate || getLocalDateString()}T12:00:00.000Z`).toISOString(),
        harvestCycleDays: cycle,
        imageUrl: formImageUrl.trim(),
        notes: formNotes.trim(),
        optimalThresholds: formAutoTargets ? automatic.day : manualDay,
        thresholdPolicy,
      };

      if (isCreatingNewPlant) {
        const newPlant = {
          id: editingPlantId || `plant-${Date.now()}`,
          ...plantPayload,
        };
        await addNewPlantProfile(newPlant);
        if (useAppStore.getState().user?.id === state.user?.id) {
          useAppStore.getState().setActiveSensorSetId(assigned.id);
          handleOpenPlantRecord(newPlant.id);
        }

      } else {
        if (!await updatePlantProfile(editingPlantId, plantPayload)) throw new Error('This crop is no longer available.');

      }

      setEditPlantModalVisible(false);
    } catch (err) {
      console.warn('[plants] Error saving plant:', err);
      showAlert('Save Failed', err?.message || 'Could not save plant details.');
    } finally {
      setIsSavingPlant(false);
    }
  };

  // 9. Delete plant item entirely (profile, daily logs, and photos)
  const handleConfirmDeletePlantEntirely = (plant) => {
    if (!plant) return;

    const doDelete = async () => {
      try {
        await deletePlantProfileEntirely(plant.id);
        const msg = `Crop "${plant.name}" and all its historical daily logs, sensor data, and photos have been permanently deleted from the database.`;

          showAlert('Plant Deleted', msg);

        if (selectedPlantId === plant.id) {
          setSelectedPlantId(null);
        }
      } catch (err) {
        console.warn('[plants] Error deleting plant entirely:', err);
        showAlert('Delete Failed', err?.message || 'Could not delete plant profile.');
      }
    };



    showAlert(
      'Delete Plant Item Entirely',
      `Permanently delete "${plant.name}" (${plant.variety}) entirely?\n\nThis will remove the plant profile and all its daily sensor logs and photos from Firestore.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete Plant Entirely', style: 'destructive', onPress: doDelete },
      ]
    );
  };

  // 10. Restore / Fetch logs from Cloud Database
  const handleRestoreLogsFromDatabase = async (plantId = null) => {
    setIsRestoringDatabase(true);
    try {
      const res = await fetchLogsFromDatabase(plantId || undefined);
      const msg = res.message || `Successfully fetched ${res.count} historical records from Firestore.`;

        showAlert('Database Hydrated', msg);

    } catch (err) {
      console.warn('[plants] Error restoring logs from database:', err);
      showAlert('Database Fetch Error', err?.message || 'Could not fetch records from Firestore.');
    } finally {
      setIsRestoringDatabase(false);
    }
  };

  // 6. Export all daily records to CSV
  const handleOpenExportCsv = async () => {
    if (!openedPlant || exportingCsv) return;
    setExportingCsv(true);
    try {
      const references = [...new Set(activePlantDailyLogs.flatMap((record) => (record.photos || []).map((photo) => photo.imageUrl).filter(Boolean)))];
      const photos = {};
      // Sequential reads bound memory usage on phones when several photos are attached.
      for (const reference of references) {
        if (reference.startsWith('hygrow-photo:') || reference.startsWith('data:image/')) photos[reference] = await exportLogPhotoDataUri(reference);
      }
      const { buildPlantLogExport } = await loadPlantLogExport();
      const exportKeys = getExportKeys();
      const exported = buildPlantLogExport(openedPlant, activePlantDailyLogs, photos, exportKeys);
      setCsvTextContent(exported.csv);
      setCsvArchive(exported.archive);
      setCsvSensorScope(exportKeys.join(','));
    } catch (error) { showAlert('Export Failed', error?.message || 'Reconnect to load the saved photos before exporting.'); }
    finally { setExportingCsv(false); }
  };

  // Filtered plant items for the main list
  const filteredPlantList = useMemo(() => {
    if (!plantListSearch.trim()) return profiles;
    const q = plantListSearch.toLowerCase().trim();
    return profiles.filter((p) => {
      return (
        p.name.toLowerCase().includes(q) ||
        p.variety.toLowerCase().includes(q) ||
        p.zone.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.currentStage.toLowerCase().includes(q)
      );
    });
  }, [profiles, plantListSearch]);

  // Filtered day-wise logs for the opened plant
  const filteredDailyLogs = useMemo(() => {
    return filterPlantDailyLogs(activePlantDailyLogs, {
      timeRange: dayTimeRange,
      onlyWithPhotos: onlyDaysWithPhotos,
      stageFilter: dayStageFilter,
      searchQuery: daySearchQuery,
    });
  }, [activePlantDailyLogs, dayTimeRange, onlyDaysWithPhotos, dayStageFilter, daySearchQuery]);

  const activeEvidencePeriod = evidencePeriod === 'live' && !trendsEnabled ? '7d' : evidencePeriod;
  const evidenceLogs = useMemo(() => filterPlantDailyLogs(activePlantDailyLogs.filter(log => log.plantId === selectedPlantId), {
    timeRange: activeEvidencePeriod === 'live' ? '7d' : activeEvidencePeriod,
  }), [activePlantDailyLogs, activeEvidencePeriod, selectedPlantId]);

  // Paginated daily logs
  const paginatedDailyLogs = useMemo(() => {
    return filteredDailyLogs.slice(0, visibleDaysCount);
  }, [filteredDailyLogs, visibleDaysCount]);

  // Count of days with attached photos
  const daysWithPhotosCount = useMemo(() => {
    return activePlantDailyLogs.filter((d) => d.photos && d.photos.length > 0).length;
  }, [activePlantDailyLogs]);

  const plantGridGap = 16;
  const plantGridColumns = plantGridWidth > 0
    ? Math.max(1, Math.floor((plantGridWidth + plantGridGap) / (320 + plantGridGap)))
    : 1;
  const plantCardWidth = plantGridWidth > 0
    ? (plantGridWidth - (plantGridColumns - 1) * plantGridGap) / plantGridColumns
    : '100%';

  // =========================================================================
  // VIEW 1: DEDICATED DAY-WISE LOG RECORD PAGE (WHEN AN ITEM IS OPENED)
  // =========================================================================
  if (openedPlant && !showCropList && !showDetailedRecords) {
    return (
      <AtmosphericBackground style={styles.container} decorations={false}>
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <PlantEvidenceWorkspace key={openedPlant.id}
            plant={openedPlant} sensorSet={assignedSensorSet} logs={evidenceLogs} allLogs={activePlantDailyLogs}
            metrics={visibleMetrics} period={activeEvidencePeriod} onPeriod={setEvidencePeriod} savedDate={savedEvidenceDate}
            trendsEnabled={trendsEnabled} exporting={exportingCsv}
            onCrops={() => setCropPickerOpen(open => !open)}
            onZone={() => { setSelectedSetToAssign(assignedSensorSet?.id || ''); setReassignModalVisible(true); }}
            onAdd={() => router.push({ pathname: '/plant-photo', params: { plantId: openedPlant.id } })}
            onExport={handleOpenExportCsv} onDetails={() => setShowDetailedRecords(true)}
            onInspectPhoto={(photo, log) => setInspectItem({ type: 'photo', title: openedPlant.name + ' · ' + log.formattedDate, data: photo })}
            onDownload={handleDownloadDay}
            controls={cropPickerOpen && <View style={styles.headerActions}>
              {profiles.map(profile => <PressableScale key={profile.id} accessibilityRole="button"
                accessibilityState={{ selected: profile.id === openedPlant.id }} style={styles.restoreBtn}
                onPress={() => handleOpenPlantRecord(profile.id)}>
                <Text style={styles.restoreBtnText}>{profile.name}</Text>
              </PressableScale>)}
              <PressableScale accessibilityRole="button" style={styles.restoreBtn} onPress={() => {
                setCropPickerOpen(false);
                handleBackToPlantsList();
              }}>
                <Text style={styles.restoreBtnText}>Manage crops</Text>
              </PressableScale>
            </View>}
          />
        </ScrollView>
        {renderModalHost()}
      </AtmosphericBackground>
    );
  }

  if (openedPlant && !showCropList && showDetailedRecords) {
    return (
      <AtmosphericBackground style={styles.container}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Back Navigation Bar */}
          <View style={styles.backNavRow}>
            <PressableScale
              style={styles.backButton}
              onPress={() => setShowDetailedRecords(false)}
              activeScale={0.97}
            >
              <ArrowLeft size={16} color={themeColors.text} strokeWidth={2.4} />
              <Text style={styles.backButtonText}>Back to Plant logs</Text>
            </PressableScale>

            <View style={styles.topRightActions}>
              <PressableScale
                style={styles.addBtn}
                onPress={() => router.push({ pathname: '/plant-photo', params: { plantId: openedPlant.id } })}
                activeScale={0.96}
              >
                <Camera size={15} color="#FFFFFF" strokeWidth={2.4} />
                <Text style={styles.addBtnText}>
                  {width >= 600 ? "+ Log Today's Entry" : '+ Log Entry'}
                </Text>
              </PressableScale>

              <PressableScale
                style={[styles.syncBtn, syncing && styles.syncBtnDisabled]}
                onPress={handleSyncDatabaseClick}
                disabled={syncing}
                activeScale={0.96}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Database size={14} color="#FFFFFF" strokeWidth={2.2} />
                )}
                <Text style={styles.syncBtnText}>{syncing ? 'Syncing...' : 'Sync Database'}</Text>
              </PressableScale>
            </View>
          </View>

          {/* Plant Hero Header Banner */}
          <View style={styles.openedPlantHero}>
            <View style={styles.openedPlantHeroTop}>
              <SafeImage
                source={{ uri: openedPlant.imageUrl }}
                style={styles.openedPlantHeroImage}
                resizeMode="cover"
              />
              <View style={styles.openedPlantHeroDetails}>
                <View style={styles.heroBadgeRow}>
                  <View style={styles.categoryBadge}>
                    <Text style={styles.categoryBadgeText} numberOfLines={1}>
                      {openedPlant.category}
                    </Text>
                  </View>
                  <View style={styles.stageBadge}>
                    <Text style={styles.stageBadgeText}>{openedPlant.currentStage}</Text>
                  </View>
                  <View style={styles.databaseBadge}>
                    <Database size={11} color={themeColors.primary} />
                    <Text style={styles.databaseBadgeText}>DATABASE RECORD</Text>
                  </View>
                </View>

                <View style={styles.heroTitleRow}>
                  <Text style={styles.openedPlantHeroTitle}>{openedPlant.name}</Text>
                  <PressableScale
                    style={styles.heroEditPill}
                    onPress={() => handleOpenEditPlantModal(openedPlant)}
                    activeScale={0.95}
                  >
                    <Edit3 size={12} color={themeColors.primary} />
                    <Text style={styles.heroEditPillText}>Edit Crop</Text>
                  </PressableScale>
                </View>
                <Text style={styles.openedPlantHeroVariety}>
                  {openedPlant.variety} • <Text style={styles.highlightText}>📍 {openedPlant.zone}</Text>
                </Text>

                <View style={styles.openedPlantMetaRow}>
                  <View style={styles.metaRowItem}>
                    <Calendar size={13} color={themeColors.textSecondary} />
                    <Text style={styles.metaRowText}>
                      Planted {new Date(openedPlant.plantingDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </Text>
                  </View>
                  <View style={styles.metaRowItem}>
                    <Clock size={13} color={themeColors.textSecondary} />
                    <Text style={styles.metaRowText}>
                      {activePlantStats.daysGrown} Days Cultivated • {openedPlant.harvestCycleDays}-Day Cycle
                    </Text>
                  </View>
                </View>

                <Text style={styles.openedPlantNotes} numberOfLines={2}>
                  {openedPlant.notes}
                </Text>
              </View>
            </View>

            {/* 1-Year Historical Sensor Summary Strip: Clean Grid of Stat Tiles */}
            <View style={styles.openedPlantStatsStrip}>
              <View style={styles.openedPlantStatItem}>
                <Text style={styles.openedPlantStatLabel}>LOG RECORDS</Text>
                <Text style={styles.openedPlantStatValue}>{activePlantDailyLogs.length} Records</Text>
              </View>
              <View style={styles.openedPlantStatItem}>
                <Text style={styles.openedPlantStatLabel}>PHOTOS</Text>
                <Text style={styles.openedPlantStatValue}>{activePlantGrowthPhotos.filter((entry) => entry.imageUrl).length} Snaps</Text>
              </View>
              {visibleMetrics.filter(({ key }) => ['temperature', 'humidity', 'ph'].includes(key)).map(metric => {
                const values = activePlantDailyLogs.map(log => log.readings?.[metric.key]).filter(isMeasured);
                const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
                return (
                  <View key={metric.key} style={styles.openedPlantStatItem}>
                    <Text style={styles.openedPlantStatLabel}>{metric.short} average</Text>
                    <Text style={styles.openedPlantStatValue}>{formatLogReading(average, metric)}</Text>
                  </View>
                );
              })}
              {showCompliance && activePlantDailyLogs.length > 0 && (
                <View style={styles.openedPlantStatItem}>
                  <Text style={styles.openedPlantStatLabel}>COMPLIANCE</Text>
                  <Text style={[styles.openedPlantStatValue, { color: '#10B981' }]}>
                    {activePlantStats.optimalCompliancePercent}%
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* SENSOR SET MAPPING & INTEGRATION CONTROL PANEL */}
          <View style={styles.sensorSetAssignmentCard}>
            <View style={styles.sensorSetCardHeader}>
              <View style={styles.sensorSetHeaderLeft}>
                <Cpu size={16} color={themeColors.primary} />
                <Text style={styles.sensorSetCardTitle}>ASSIGNED SENSOR SET & ZONE</Text>
              </View>
              <View style={styles.sensorSetBadge}>
                <Text style={styles.sensorSetBadgeText}>{assignedSensorSet.id.toUpperCase()}</Text>
              </View>
            </View>

            <View style={styles.sensorSetDetailsRow}>
              <View style={styles.sensorSetDetailCol}>
                <Text style={styles.sensorSetDetailLabel}>Sensor Set Name</Text>
                <Text style={styles.sensorSetDetailVal}>{assignedSensorSet.name}</Text>
              </View>
              <View style={styles.sensorSetDetailCol}>
                <Text style={styles.sensorSetDetailLabel}>Assigned Zone</Text>
                <Text style={styles.sensorSetDetailVal}>📍 {assignedSensorSet.zone}</Text>
              </View>
              <View style={styles.sensorSetDetailCol}>
                <Text style={styles.sensorSetDetailLabel}>Growing System</Text>
                <Text style={styles.sensorSetDetailVal}>{assignedSensorSet.growingSystem}</Text>
              </View>
            </View>

            {/* Actions for this specific plant and sensor set */}
            <View style={styles.sensorSetActionsRow}>
              <PressableScale
                style={[styles.fetchSensorLogBtn, isFetchingSinglePlant && styles.actionBtnDisabled]}
                onPress={handleFetchTodayLogForOpenedPlant}
                disabled={isFetchingSinglePlant || dailyLogger.isSyncing || openedPlant.id !== sensorPlant.id}
                activeScale={0.97}
              >
                {isFetchingSinglePlant ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <RefreshCw size={14} color="#FFFFFF" strokeWidth={2.2} />
                )}
                <Text style={styles.fetchSensorLogBtnText}>
                  {isFetchingSinglePlant ? 'Fetching Sensor Data...' : "Fetch Sensor Data & Create Today's Log"}
                </Text>
              </PressableScale>

              <PressableScale
                style={styles.editCropDetailsBtn}
                onPress={() => handleOpenEditPlantModal(openedPlant)}
                activeScale={0.97}
              >
                <Edit3 size={13} color={themeColors.primary} strokeWidth={2.2} />
                <Text style={styles.editCropDetailsBtnText}>Edit Crop Details</Text>
              </PressableScale>

              <PressableScale
                style={styles.reassignSetBtn}
                onPress={() => {
                  setSelectedSetToAssign(openedPlant.sensorSetId || 'set-main');
                  setReassignModalVisible(true);
                }}
                activeScale={0.97}
              >
                <Sliders size={13} color={themeColors.primary} strokeWidth={2.2} />
                <Text style={styles.reassignSetBtnText}>Reassign Sensor Set</Text>
              </PressableScale>

              <PressableScale
                style={[styles.fetchDbBtn, isRestoringDatabase && styles.actionBtnDisabled]}
                onPress={() => handleRestoreLogsFromDatabase(openedPlant.id)}
                disabled={isRestoringDatabase}
                activeScale={0.97}
              >
                {isRestoringDatabase ? (
                  <ActivityIndicator size="small" color="#3B82F6" />
                ) : (
                  <Download size={13} color="#3B82F6" strokeWidth={2.2} />
                )}
                <Text style={styles.fetchDbBtnText}>
                  {isRestoringDatabase ? 'Restoring...' : 'Restore From DB'}
                </Text>
              </PressableScale>

              <PressableScale
                style={styles.exportCsvBtn}
                onPress={handleOpenExportCsv}
                disabled={exportingCsv}
                activeScale={0.97}
              >
                <Download size={13} color="#10B981" strokeWidth={2.2} />
                <Text style={styles.exportCsvBtnText}>{exportingCsv ? 'Preparing photos…' : 'Export CSV'}</Text>
              </PressableScale>

              <PressableScale
                style={styles.deleteEntirePlantBtn}
                onPress={() => handleConfirmDeletePlantEntirely(openedPlant)}
                activeScale={0.97}
              >
                <Trash2 size={13} color="#EF4444" strokeWidth={2.2} />
                <Text style={styles.deleteEntirePlantBtnText}>Delete Plant Entirely</Text>
              </PressableScale>

              <PressableScale
                style={styles.wipeCropHistoryBtn}
                onPress={handleDeleteEntireCropHistory}
                activeScale={0.97}
              >
                <Trash2 size={13} color="#F59E0B" strokeWidth={2.2} />
                <Text style={styles.wipeCropHistoryBtnText}>Clear Daily Logs Only</Text>
              </PressableScale>
            </View>
          </View>

          {visibleMetrics.length > 0 ? (
            <View style={styles.environmentalTrendsCard}>
              <View style={styles.trendsHeader}>
                <View style={styles.trendsHeaderLeft}>
                  <Activity size={15} color={themeColors.primary} />
                  <Text style={styles.trendsTitle}>7-DAY ENVIRONMENTAL TRENDS</Text>
                </View>
                <Text style={styles.trendsSubtitle}>Historical readings from {assignedSensorSet.name}</Text>
              </View>
              <View style={styles.trendsGrid}>
                {visibleMetrics.map(metric => {
                  const values = recent7Days.map(record => record.readings?.[metric.key]).filter(isMeasured);
                  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
                  const Icon = metric.icon;
                  return (
                    <View key={metric.key} style={styles.trendTile}>
                      <View style={styles.trendTileTop}>
                        <Icon size={12} color={metric.color} />
                        <Text style={styles.trendTileLabel}>{metric.short}</Text>
                        <Text style={styles.trendTileAvg}>{formatLogReading(average, metric)}</Text>
                      </View>
                      {values.length > 0 && (
                        <View style={styles.barsContainer}>
                          {recent7Days.map(record => {
                            const value = record.readings?.[metric.key];
                            return (
                              <View key={record.id} style={styles.barCol}>
                                {isMeasured(value) && <View style={[styles.barFill, {
                                  height: Math.max(10, Math.min(36, (value - metric.offset) * metric.scale)),
                                  backgroundColor: metric.color,
                                }]} />}
                                <Text style={styles.barDayText}>{record.dateString.slice(8)}</Text>
                              </View>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          ) : (
            <Text style={styles.trendsSubtitle}>No sensors are enabled in Settings.</Text>
          )}

          {visibleMetrics.length > 0 && openedPlant.id === sensorPlant.id && <View style={styles.dailyLoggerPanel}>
            <View style={styles.dailyLoggerTopRow}>
              <View style={styles.dailyLoggerTitleGroup}>
                <View style={styles.dailyLoggerPulseDot} />
                <Activity size={15} color={themeColors.primary} />
                <Text style={styles.dailyLoggerTitle}>AUTOMATED DAILY SENSOR LOGGER</Text>
              </View>
              <View style={styles.dailyLoggerBadgeRow}>
                <View style={styles.sampleCountPill}>
                  <Text style={styles.sampleCountPillText}>
                    {dailyLogger.sampleCount} Readings Averaged Today
                  </Text>
                </View>
                <View
                  style={[
                    styles.firestoreStatusPill,
                    dailyLogger.lastSyncedAt && styles.firestoreStatusPillActive,
                  ]}
                >
                  <Database
                    size={11}
                    color={dailyLogger.lastSyncedAt ? '#10B981' : themeColors.textMuted}
                  />
                  <Text
                    style={[
                      styles.firestoreStatusText,
                      dailyLogger.lastSyncedAt && styles.firestoreStatusTextActive,
                    ]}
                  >
                    {dailyLogger.isSyncing
                      ? 'Syncing to Firestore...'
                      : dailyLogger.lastSyncedAt
                      ? 'Firestore Synced'
                      : 'Firestore Auto-Sync Ready'}
                  </Text>
                </View>
              </View>
            </View>

            <Text style={styles.dailyLoggerDesc}>
              {openedPlant.name} readings for {dailyLogger.todayDateString} are averaged and synced to Firestore. {dailyLogger.isOffline ? dailyLogger.connectionError || (dailyLogger.connectionStatus === 'connected' ? 'Device connected. Waiting for a fresh sensor sample.' : 'Waiting for the assigned device.') : 'Receiving sensor readings.'}
            </Text>

            {dailyLogger.syncError ? <Text style={styles.dailyLoggerDesc}>{dailyLogger.syncError}</Text> : null}
            {dailyLogger.sampleCount > 0 && (
              <View style={styles.dailyLoggerAveragesRow}>
                {visibleMetrics.map(metric => (
                  <View key={metric.key} style={styles.dailyAvgChip}>
                    <Text style={styles.dailyAvgChipLabel}>{metric.short} average</Text>
                    <Text style={styles.dailyAvgChipVal}>{formatLogReading(dailyLogger.todayRecord.readings?.[metric.key], metric)}</Text>
                    <Text style={styles.dailyAvgChipRange}>
                      {formatLogRange(dailyLogger.todayRecord.minReadings?.[metric.key], dailyLogger.todayRecord.maxReadings?.[metric.key], metric)}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {/* Action Buttons Row */}
            <View style={styles.dailyLoggerActionRow}>
              <PressableScale
                style={[
                  styles.dailyLoggerSyncBtn,
                  dailyLogger.isSyncing && styles.dailyLoggerSyncBtnDisabled,
                ]}
                onPress={handleSyncTodayAverage}
                disabled={dailyLogger.isSyncing}
                activeScale={0.97}
              >
                {dailyLogger.isSyncing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <CheckCircle2 size={14} color="#FFFFFF" strokeWidth={2.2} />
                )}
                <Text style={styles.dailyLoggerSyncBtnText}>
                  {dailyLogger.isSyncing
                    ? 'Syncing to Firestore...'
                    : "Store Today's Average in Firestore"}
                </Text>
              </PressableScale>

            </View>
          </View>}

          {/* DAY-WISE FILTER & TIMELINE CONTROLS */}
          <View style={styles.filterCard}>
            <View style={styles.searchBar}>
              <Search size={15} color={themeColors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder={`Search ${openedPlant.name} day-wise logs by date, notes, stage...`}
                placeholderTextColor={themeColors.textMuted}
                value={daySearchQuery}
                onChangeText={setDaySearchQuery}
              />
              {daySearchQuery ? (
                <Pressable onPress={() => setDaySearchQuery('')}>
                  <X size={15} color={themeColors.textMuted} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.filterSubRow}>
              <Text style={styles.filterRowLabel}>Timeframe:</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScrollRow}>
                {TIME_RANGES.map((tr) => (
                  <Pressable
                    key={tr.id}
                    style={[styles.filterPill, dayTimeRange === tr.id && styles.filterPillActive]}
                    onPress={() => setDayTimeRange(tr.id)}
                  >
                    <Text style={[styles.filterPillText, dayTimeRange === tr.id && styles.filterPillTextActive]}>
                      {tr.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>

            <View style={styles.filterSubRow}>
              <Text style={styles.filterRowLabel}>Filter Views:</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScrollRow}>
                <Pressable
                  style={[styles.filterPill, onlyDaysWithPhotos && styles.filterPillActive]}
                  onPress={() => setOnlyDaysWithPhotos(!onlyDaysWithPhotos)}
                >
                  <Text style={[styles.filterPillText, onlyDaysWithPhotos && styles.filterPillTextActive]}>
                    📷 Only Days with Photos ({daysWithPhotosCount})
                  </Text>
                </Pressable>

                <Pressable
                  style={[styles.filterPill, dayStageFilter === 'All' && !onlyDaysWithPhotos && styles.filterPillActive]}
                  onPress={() => {
                    setOnlyDaysWithPhotos(false);
                    setDayStageFilter('All');
                  }}
                >
                  <Text style={[styles.filterPillText, dayStageFilter === 'All' && !onlyDaysWithPhotos && styles.filterPillTextActive]}>
                    All Days ({activePlantDailyLogs.length})
                  </Text>
                </Pressable>
              </ScrollView>
            </View>

            <View style={styles.filterSubRow}>
              <Text style={styles.filterRowLabel}>Growth Stage:</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScrollRow}>
                {['All', ...GROWTH_STAGES].map((st) => (
                  <Pressable
                    key={st}
                    style={[styles.filterPill, dayStageFilter === st && styles.filterPillActive]}
                    onPress={() => setDayStageFilter(st)}
                  >
                    <Text style={[styles.filterPillText, dayStageFilter === st && styles.filterPillTextActive]}>
                      {st}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </View>

          {/* DAY-WISE LISTING HEADER */}
          <View style={styles.dayWiseHeaderRow}>
            <View>
              <Text style={styles.dayWiseTitle}>Day-Wise Log Records from Database</Text>
              <Text style={styles.dayWiseSub}>
                Showing {paginatedDailyLogs.length} of {filteredDailyLogs.length} daily entries with attached canopy photos
              </Text>
            </View>
          </View>

          {/* DAY-WISE TIMELINE LIST */}
          {filteredDailyLogs.length === 0 ? (
            <View style={styles.emptyState}>
              <Calendar size={36} color={themeColors.primary} />
              <Text style={styles.emptyTitle}>No Daily Log Entries Found</Text>
              <Text style={styles.emptySub}>
                No records match your current timeframe or photo filter for {openedPlant.name}.
              </Text>
              <PressableScale
                style={styles.emptyActionBtn}
                onPress={() => {
                  setDayTimeRange('365d');
                  setOnlyDaysWithPhotos(false);
                  setDayStageFilter('All');
                  setDaySearchQuery('');
                }}
              >
                <Text style={styles.emptyActionText}>Reset Filters</Text>
              </PressableScale>
            </View>
          ) : (
            <View style={styles.dayWiseList}>
              {paginatedDailyLogs.map((dayLog) => (
                <DayLogRecordCard
                  key={dayLog.id}
                  dayLog={dayLog}
                  plantProfile={openedPlant}
                  colors={themeColors}
                  windowWidth={width}
                  visibleMetrics={visibleMetrics}
                  showCompliance={showCompliance}
                  onInspectTelemetry={() =>
                    setInspectItem({
                      type: 'daily',
                      title: `${openedPlant.name} • ${dayLog.formattedDate}`,
                      data: {
                        plantName: openedPlant.name,
                        stage: dayLog.stage,
                        timestamp: dayLog.timestamp,
                        notes: dayLog.notes || `Day ${dayLog.dayNumber} database log record for ${openedPlant.name} (${openedPlant.zone}).`,
                        imageUrl: dayLog.photos.length > 0 ? dayLog.photos[0].imageUrl : openedPlant.imageUrl,
                        readings: dayLog.readings,
                        isAutomatedDailyAvg: dayLog.isAutomatedDailyAvg,
                        sampleCount: dayLog.sampleCount,
                        minReadings: dayLog.minReadings,
                        maxReadings: dayLog.maxReadings,
                        isFirestoreSynced: dayLog.isFirestoreSynced,
                      },
                    })
                  }
                  onInspectPhoto={(photo) =>
                    setInspectItem({
                      type: 'photo',
                      title: `${openedPlant.name} • ${dayLog.formattedDate}`,
                      data: photo,
                    })
                  }
                  onAttachPhoto={() =>
                    handleOpenUploadModal(openedPlant.id, dayLog.dateString, dayLog.stage)
                  }
                  onEditPhoto={handleEditPhoto}
                  onDownloadDay={() => handleDownloadDay(dayLog)}
                  downloadingDay={downloadingDay === dayLog.id}
                  onDeleteLog={() => handleDeleteDayLog(dayLog)}
                />
              ))}

              {/* Load more button if there are remaining days */}
              {paginatedDailyLogs.length < filteredDailyLogs.length && (
                <PressableScale
                  style={styles.loadMoreBtn}
                  onPress={() => setVisibleDaysCount((prev) => Math.min(prev + 30, filteredDailyLogs.length))}
                  activeScale={0.98}
                >
                  <Text style={styles.loadMoreBtnText}>
                    Load 30 More Days ({filteredDailyLogs.length - paginatedDailyLogs.length} remaining)
                  </Text>
                </PressableScale>
              )}
            </View>
          )}
        </ScrollView>

        {renderModalHost()}
      </AtmosphericBackground>
    );
  }

  // =========================================================================
  // VIEW 2: EMPTY OR LOADING WORKSPACE
  // =========================================================================
  if (!showCropList && !profiles.length) {
    return (
      <AtmosphericBackground style={styles.container} decorations={false}>
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <PlantEvidenceWorkspace
            plant={null} sensorSet={null} logs={[]} allLogs={[]} metrics={visibleMetrics}
            period={activeEvidencePeriod === 'live' ? '7d' : activeEvidencePeriod} onPeriod={setEvidencePeriod}
            trendsEnabled={trendsEnabled} liveEnabled={false} canAdd={false}
            emptyMessage={loading ? 'Loading plant records…' : 'Add a plant to start recording readings and photos.'}
            controls={<View style={styles.headerActions}>
              <PressableScale accessibilityRole="button" style={styles.newCropBtn} onPress={handleOpenAddPlantModal}>
                <Plus size={15} color={themeColors.adapt('#111914', '#FFFFFF')} />
                <Text style={{ color: themeColors.adapt('#111914', '#FFFFFF'), fontWeight: '700' }}>Add plant</Text>
              </PressableScale>
              <PressableScale accessibilityRole="button" style={styles.restoreBtn}
                onPress={handleRestoreLogsFromDatabase} disabled={isRestoringDatabase}>
                <Download size={15} color={themeColors.primary} />
                <Text style={styles.restoreBtnText}>{isRestoringDatabase ? 'Restoring…' : 'Restore records'}</Text>
              </PressableScale>
            </View>}
          />
        </ScrollView>
        {renderModalHost()}
      </AtmosphericBackground>
    );
  }

  // VIEW 3: MANAGE LEGACY CROPS
  return (
    <AtmosphericBackground style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header Banner */}
        <View style={styles.header}>
          <View style={styles.headerTextWrap}>
            <PlantLogsHeading />
          </View>

          <View style={styles.headerActions}>
            <PressableScale
              style={styles.newCropBtn}
              onPress={handleOpenAddPlantModal}
              activeScale={0.96}
            >
              <Plus size={15} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.newCropBtnText}>+ Add Plant</Text>
            </PressableScale>

            {profiles.length > 0 && <PressableScale
              style={styles.addBtn}
              onPress={() => router.push({ pathname: '/plant-photo', params: { plantId: activePlantId || profiles[0].id } })}
              activeScale={0.96}
            >
              <Camera size={15} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.addBtnText}>Record plant log</Text>
            </PressableScale>}

            <PressableScale
              style={[styles.restoreBtn, isRestoringDatabase && styles.syncBtnDisabled]}
              onPress={() => handleRestoreLogsFromDatabase()}
              disabled={isRestoringDatabase}
              activeScale={0.96}
            >
              {isRestoringDatabase ? (
                <ActivityIndicator size="small" color={themeColors.primary} />
              ) : (
                <Download size={14} color={themeColors.primary} strokeWidth={2.2} />
              )}
              <Text style={styles.restoreBtnText}>
                {isRestoringDatabase ? 'Restoring...' : 'Restore DB'}
              </Text>
            </PressableScale>

            <PressableScale
              style={[styles.syncBtn, syncing && styles.syncBtnDisabled]}
              onPress={handleSyncDatabaseClick}
              disabled={syncing}
              activeScale={0.96}
            >
              {syncing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Database size={15} color="#FFFFFF" strokeWidth={2.2} />
              )}
              <Text style={styles.syncBtnText}>{syncing ? 'Syncing...' : 'Sync Database'}</Text>
            </PressableScale>
          </View>
        </View>

        {/* OVERVIEW DASHBOARD: ACTIVE CROPS, SENSOR SETS, & REAL-TIME TELEMETRY PROVENANCE */}
        <View style={styles.dashboardStatsOverview}>
          <View style={styles.dashStatCard}>
            <Text style={styles.dashStatLabel}>ACTIVE CROPS</Text>
            <Text style={styles.dashStatVal}>{profiles.length} Crops</Text>
            <Text style={styles.dashStatSub}>Monitored Daily</Text>
          </View>
          <View style={styles.dashStatCard}>
            <Text style={styles.dashStatLabel}>SENSOR SETS</Text>
            <Text style={styles.dashStatVal}>{sensorSets.length} Sensor Sets</Text>
            <Text style={styles.dashStatSub} numberOfLines={1}>{[...new Set(sensorSets.map(set => set.zone).filter(Boolean))].join(', ') || 'No zones configured'}</Text>
          </View>
          {visibleMetrics.length > 0 && <>
          <View style={styles.dashStatCard}>
            <Text style={styles.dashStatLabel}>TODAY'S READINGS</Text>
            <Text style={styles.dashStatVal}>{dailyLogger.sampleCount} Samples</Text>
            <Text style={styles.dashStatSub}>Recorded from your sensors</Text>
          </View>
          <View style={styles.dashStatCard}>
            <Text style={styles.dashStatLabel}>TELEMETRY PROVENANCE</Text>
            <View style={styles.sourcePillWrap}>
              <View
                style={[
                  styles.sourceDot,
                  dailyLogger.isOffline
                    ? styles.sourceDotSim
                    : styles.sourceDotLive,
                ]}
              />
              <Text
                style={[
                  styles.dashStatVal,
                  { fontSize: 13 },
                  dailyLogger.isOffline
                    ? { color: '#F59E0B' }
                    : { color: '#10B981' },
                ]}
              >
                {dailyLogger.isOffline ? 'WAITING FOR DATA' : 'LIVE HARDWARE'}
              </Text>
            </View>
            <Text style={styles.dashStatSub}>
              {dailyLogger.isOffline
                ? 'Waiting for the assigned device'
                : 'ESP32 Probes Connected'}
            </Text>
          </View>
          </>}
        </View>

        {visibleMetrics.length > 0 && (
        <View style={styles.catalogAutoLogBar}>
          <View style={styles.catalogAutoLogLeft}>
            <View style={styles.dailyLoggerPulseDot} />
            <Activity size={14} color={themeColors.primary} />
            <Text style={styles.catalogAutoLogTitle}>
              {sensorPlant?.name || "Sensor log"}: {dailyLogger.sampleCount} samples today ({dailyLogger.todayDateString})
            </Text>
          </View>
          <View style={styles.catalogAutoLogPill}>
            <Database size={11} color="#10B981" />
            <Text style={styles.catalogAutoLogPillText}>
              {dailyLogger.lastSyncedAt ? 'SYNCED' : dailyLogger.sampleCount ? 'SAVED ON DEVICE' : 'AWAITING READINGS'}
            </Text>
          </View>
        </View>
        )}

        {/* Search Plants Catalog */}
        <View style={styles.catalogSearchCard}>
          <View style={styles.searchBar}>
            <Search size={16} color={themeColors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search plants by crop name, variety, system, zone, or stage..."
              placeholderTextColor={themeColors.textMuted}
              value={plantListSearch}
              onChangeText={setPlantListSearch}
            />
            {plantListSearch ? (
              <Pressable onPress={() => setPlantListSearch('')}>
                <X size={16} color={themeColors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.catalogCountText}>
            Showing {filteredPlantList.length} crops with recorded log history
          </Text>
        </View>

        {/* Grid of Plant Items Listed in Logs */}
        <View
          style={styles.plantItemsGrid}
          onLayout={(event) => {
            const nextWidth = Math.floor(event.nativeEvent.layout.width);
            if (nextWidth !== plantGridWidth) setPlantGridWidth(nextWidth);
          }}
        >
          {loading && profiles.length === 0 ? (
            <View accessibilityLabel="Loading plant records" accessibilityState={{ busy: true }} style={{ width: '100%', gap: spacing.sm }}>
              <SkeletonLoader width="60%" height={24} />
              <SkeletonLoader height={130} />
              <SkeletonLoader height={130} />
            </View>
          ) : profiles.length === 0 ? (
            <View style={{ alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.lg }}>
              <Text style={{ color: themeColors.text, fontSize: 18, fontWeight: '600' }}>No plant records yet</Text>
              <Text style={{ color: themeColors.textSecondary }}>Add a plant to start recording readings and photos.</Text>
            </View>
          ) : filteredPlantList.map((plant) => (
            <PlantItemCatalogCard
              key={plant.id}
              plant={plant}
              colors={themeColors}
              cardWidth={plantCardWidth}
              showPh={visibleSensorKeys.includes('ph')}
              onOpenRecord={() => handleOpenPlantRecord(plant.id)}
              onEdit={() => handleOpenEditPlantModal(plant)}
              onDelete={() => handleConfirmDeletePlantEntirely(plant)}
            />
          ))}
        </View>
      </ScrollView>

      {renderModalHost()}
      </AtmosphericBackground>
  );

  // =========================================================================
  // MODAL RENDERERS
  // =========================================================================
  function renderModalHost() {
    const visible = appAlert.visible || modalVisible || !!inspectItem || reassignModalVisible || csvModalVisible || editPlantModalVisible;
    const close = () => {
      if (appAlert.visible) return dismissAlert();
      setModalVisible(false); setInspectItem(null); setReassignModalVisible(false); closeCsvModal(); setEditPlantModalVisible(false);
    };
    return (
      <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" onRequestClose={close}>
        <KeyboardAvoidingView style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {appAlert.visible ? <CustomAlert {...appAlert} embedded onDismiss={dismissAlert} /> :
            modalVisible ? renderUploadModal() : inspectItem ? renderInspectModal() :
            reassignModalVisible ? renderReassignSensorSetModal() : csvModalVisible ? renderCsvExportModal() : editPlantModalVisible ? renderEditPlantModal() : null}
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  function renderUploadModal() {
    if (!modalVisible) return null;
    return (
      <React.Fragment>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle}>{editingPhoto ? 'Edit log photo' : 'Record Plant Log'}</Text>
                <Text style={styles.modalSubtitle}>
                  {editingPhoto ? 'Update photo and notes for' : 'Add a log entry for'} {targetDateString || 'today'}
                </Text>
              </View>
              <Pressable onPress={() => setModalVisible(false)} style={styles.closeBtn}>
                <X size={20} color={themeColors.text} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" nestedScrollEnabled style={styles.modalBody} contentContainerStyle={styles.modalBodyContent}>
              {/* Target Plant Selector */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Target Plant Profile *</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.plantTargetScroll}>
                  {profiles.map((p) => {
                    const isTarget = targetPlantId === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        style={[styles.plantTargetPill, isTarget && styles.plantTargetPillActive]}
                        disabled={!!editingPhoto || uploading}
                        onPress={() => setTargetPlantId(p.id)}
                      >
                        <Text style={[styles.plantTargetText, isTarget && styles.plantTargetTextActive]}>
                          {p.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Target Date */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Log Date</Text>
                <View style={styles.datePickerWrap}>
                  <Calendar size={15} color={themeColors.primary} />
                  <TextInput
                    style={styles.dateInput}
                    value={targetDateString}
                    editable={!editingPhoto && !uploading}
                    onChangeText={setTargetDateString}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={themeColors.textMuted}
                  />
                  <Text style={styles.dateHint}>(e.g. {new Date().toISOString().split('T')[0]})</Text>
                </View>
              </View>

              <Text style={styles.inputLabel}>Photo (optional)</Text>
              <View style={styles.photoUploadArea}>
                {selectedImage?.uri ? (
                  <View style={styles.previewContainer}>
                    <SafeImage source={{ uri: selectedImage.uri }} useFallback={false} style={styles.previewImg} resizeMode="cover" />
                    <View style={styles.previewActions}>
                      <Pressable style={styles.replaceBtn} onPress={handleTakePhoto}>
                        <Camera size={14} color="#FFFFFF" />
                        <Text style={styles.replaceBtnText}>Retake</Text>
                      </Pressable>
                      <Pressable style={styles.replaceBtn} onPress={handlePickImage}>
                        <ImageIcon size={14} color="#FFFFFF" />
                        <Text style={styles.replaceBtnText}>Library</Text>
                      </Pressable>
                      <Pressable style={[styles.replaceBtn, { backgroundColor: '#EF4444' }]} onPress={() => setSelectedImage(null)}>
                        <X size={14} color="#FFFFFF" />
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={styles.pickButtonsContainer}>
                    <PressableScale style={styles.pickButton} onPress={handleTakePhoto} activeScale={0.96}>
                      <View style={styles.pickIconBadge}>
                        <Camera size={24} color={themeColors.primary} />
                      </View>
                      <Text style={styles.pickTitle}>Take Camera Photo</Text>
                      <Text style={styles.pickSub}>Capture live canopy</Text>
                    </PressableScale>

                    <PressableScale style={styles.pickButton} onPress={handlePickImage} activeScale={0.96}>
                      <View style={styles.pickIconBadge}>
                        <ImageIcon size={24} color={themeColors.primary} />
                      </View>
                      <Text style={styles.pickTitle}>Select from Gallery</Text>
                      <Text style={styles.pickSub}>Choose saved image</Text>
                    </PressableScale>
                  </View>
                )}
              </View>

              {/* Growth Stage Selector */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Growth Stage</Text>
                <View style={styles.stageRow}>
                  {GROWTH_STAGES.map((s) => (
                    <Pressable
                      key={s}
                      style={[styles.stageBtn, stage === s && styles.stageBtnSelected]}
                      onPress={() => setStage(s)}
                    >
                      <Text style={[styles.stageBtnText, stage === s && styles.stageBtnTextSelected]}>
                        {s}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Foliar Notes */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Foliar Notes & Observations</Text>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  placeholder="e.g. Robust leaf expansion, vibrant chlorophyll, clean root zone"
                  placeholderTextColor={themeColors.textMuted}
                  value={notes}
                  onChangeText={setNotes}
                  multiline={true}
                  numberOfLines={3}
                />
              </View>

            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable style={styles.cancelBtn} onPress={() => setModalVisible(false)} disabled={uploading}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>

              <PressableScale
                style={[styles.submitBtn, uploading && styles.submitBtnDisabled]}
                onPress={handleSaveGrowthPhoto}
                disabled={uploading}
              >
                {uploading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Camera size={16} color="#FFFFFF" strokeWidth={2.2} />
                    <Text style={styles.submitBtnText}>{editingPhoto ? 'Save changes' : 'Save Log'}</Text>
                  </>
                )}
              </PressableScale>
            </View>
          </View>
        </View>
      </React.Fragment>
    );
  }

  function renderInspectModal() {
    if (!inspectItem) return null;

    return (
      <React.Fragment>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 640 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle}>{inspectItem.title || inspectItem.data.plantName}</Text>
                <Text style={styles.modalSubtitle}>
                  Recorded {new Date(inspectItem.data.timestamp).toLocaleDateString()} at{' '}
                  {new Date(inspectItem.data.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>
              <Pressable onPress={() => setInspectItem(null)} style={styles.closeBtn}>
                <X size={20} color={themeColors.text} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" nestedScrollEnabled style={styles.modalBody} contentContainerStyle={styles.modalBodyContent}>
              {inspectItem.data.imageUrl ? (
                <SafeImage
                  source={{ uri: inspectItem.data.imageUrl }}
                  useFallback={false}
                  style={styles.inspectImg}
                  resizeMode="cover"
                />
              ) : null}

              <View style={styles.inspectStageRow}>
                <View style={styles.cardStageBadge}>
                  <Text style={styles.cardStageText}>{inspectItem.data.stage}</Text>
                </View>
                <View style={styles.seasonInspectBadge}>
                  <Text style={styles.seasonInspectText}>
                    {getSeasonForDate(new Date(inspectItem.data.timestamp)) === 'Spring'
                      ? '🌸 Spring'
                      : getSeasonForDate(new Date(inspectItem.data.timestamp)) === 'Summer'
                      ? '☀️ Summer'
                      : getSeasonForDate(new Date(inspectItem.data.timestamp)) === 'Autumn'
                      ? '🍁 Autumn'
                      : '❄️ Winter'}
                  </Text>
                </View>
                <Text style={styles.inspectTimestamp}>
                  {new Date(inspectItem.data.timestamp).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </Text>
              </View>

              {inspectItem.data.notes ? (
                <View style={styles.inspectNotesCard}>
                  <Text style={styles.inspectNotesLabel}>AGRONOMIC OBSERVATIONS</Text>
                  <Text style={styles.inspectNotesText}>{inspectItem.data.notes}</Text>
                </View>
              ) : null}

              {visibleMetrics.length > 0 && inspectItem.data.isAutomatedDailyAvg ? (
                <View style={styles.autoDailyModalBadge}>
                  <View style={styles.autoDailyModalHeader}>
                    <Activity size={14} color="#10B981" />
                    <Text style={styles.autoDailyModalTitle}>
                      AUTOMATED DAILY AVERAGE SENSOR TELEMETRY
                    </Text>
                  </View>
                  <Text style={styles.autoDailyModalSub}>
                    Calculated from {inspectItem.data.sampleCount || 1} readings sampled throughout this day. Stored in Firestore collections "daily_sensor_logs" & "plant_logs" for future analysis.
                  </Text>
                  {inspectItem.data.minReadings && inspectItem.data.maxReadings ? (
                    <View style={styles.dailyMinMaxRow}>
                      {visibleMetrics.map(metric => (
                        <View key={metric.key} style={styles.minMaxItem}>
                          <Text style={styles.minMaxLabel}>{metric.short} range</Text>
                          <Text style={styles.minMaxVal}>
                            {formatLogRange(inspectItem.data.minReadings[metric.key], inspectItem.data.maxReadings[metric.key], metric)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {visibleMetrics.length > 0 && (
                <>
                  <View style={styles.syncStatusHeader}>
                    <CheckCircle2 size={14} color={themeColors.primary} />
                    <Text style={styles.readingsSectionTitle}>Recorded Sensor Readings</Text>
                  </View>
                  <View style={styles.inspectMetricsGrid}>
                    {visibleMetrics.map(metric => (
                      <MetricCard key={metric.key} icon={metric.icon} label={metric.label}
                        value={formatLogReading(inspectItem.data.readings?.[metric.key], metric)}
                        color={metric.color} colors={themeColors} />
                    ))}
                  </View>
                </>
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={[styles.submitBtn, { flex: 0, minWidth: 120 }]}
                onPress={() => setInspectItem(null)}
              >
                <Text style={styles.submitBtnText}>Close</Text>
              </Pressable>
              {inspectItem.type === 'photo' && <Pressable style={styles.submitBtn} onPress={() => handleEditPhoto(inspectItem.data)}><Edit3 size={15} color="#FFFFFF" /><Text style={styles.submitBtnText}>Edit photo</Text></Pressable>}
            </View>
          </View>
        </View>
      </React.Fragment>
    );
  }

  function renderReassignSensorSetModal() {
    if (!reassignModalVisible || !openedPlant) return null;

    return (
      <React.Fragment>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 540 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle}>Reassign Sensor Set</Text>
                <Text style={styles.modalSubtitle}>
                  Select telemetry sensor set for {openedPlant.name}
                </Text>
              </View>
              <Pressable onPress={() => setReassignModalVisible(false)} style={styles.closeBtn}>
                <X size={20} color={themeColors.text} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" nestedScrollEnabled style={styles.modalBody} contentContainerStyle={styles.modalBodyContent}>
              {/* Notice regarding historical immutability */}
              <View style={styles.immutabilityNotice}>
                <Info size={16} color={themeColors.primary} />
                <View style={styles.immutabilityNoticeTextWrap}>
                  <Text style={styles.immutabilityNoticeTitle}>Historical Sensor Immutability</Text>
                  <Text style={styles.immutabilityNoticeDesc}>
                    Reassigning this sensor set applies to future daily records. All past historical records permanently preserve the sensor set and zone that recorded them.
                  </Text>
                </View>
              </View>

              <Text style={styles.reassignListLabel}>AVAILABLE SENSOR SETS:</Text>

              {sensorSets.map((s) => {
                const isSelected = selectedSetToAssign === s.id;
                return (
                  <PressableScale
                    key={s.id}
                    style={[styles.sensorSetOptionCard, isSelected && styles.sensorSetOptionCardActive]}
                    onPress={() => setSelectedSetToAssign(s.id)}
                    activeScale={0.98}
                  >
                    <View style={styles.sensorSetOptionHeader}>
                      <View style={styles.sensorSetOptionTitleGroup}>
                        <View style={[styles.sensorOptionRadio, isSelected && styles.sensorOptionRadioActive]}>
                          {isSelected && <View style={styles.sensorOptionRadioInner} />}
                        </View>
                        <View>
                          <Text style={[styles.sensorOptionName, isSelected && styles.sensorOptionNameActive]}>
                            {s.name}
                          </Text>
                          <Text style={styles.sensorOptionZone}>📍 {s.zone}</Text>
                        </View>
                      </View>
                      <View style={styles.sensorOptionBadge}>
                        <Text style={styles.sensorOptionBadgeText}>{s.id.toUpperCase()}</Text>
                      </View>
                    </View>

                    <Text style={styles.sensorOptionSystem}>{s.growingSystem}</Text>

                    <View style={styles.sensorOptionProbesRow}>
                      <Text style={styles.sensorOptionProbesLabel}>Probes: </Text>
                      <Text style={styles.sensorOptionProbesText}>
                        {(s.sensorTypes || []).slice(0, 3).join(', ')}...
                      </Text>
                    </View>
                  </PressableScale>
                );
              })}
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={styles.cancelBtn}
                onPress={() => setReassignModalVisible(false)}
                disabled={isAssigningSet}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>

              <PressableScale
                style={[styles.submitBtn, isAssigningSet && styles.submitBtnDisabled]}
                onPress={handleConfirmReassignSensorSet}
                disabled={isAssigningSet}
              >
                {isAssigningSet ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Check size={16} color="#FFFFFF" strokeWidth={2.2} />
                    <Text style={styles.submitBtnText}>Confirm Sensor Set</Text>
                  </>
                )}
              </PressableScale>
            </View>
          </View>
        </View>
      </React.Fragment>
    );
  }

  function renderCsvExportModal() {
    if (!csvModalVisible || !openedPlant) return null;

    return (
      <React.Fragment>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 680, maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle}>Export Recorded Environmental CSV</Text>
                <Text style={styles.modalSubtitle}>
                  Historical telemetry & canopy records for {openedPlant.name}
                </Text>
              </View>
              <Pressable onPress={() => closeCsvModal()} style={styles.closeBtn}>
                <X size={20} color={themeColors.text} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" nestedScrollEnabled style={styles.modalBody} contentContainerStyle={styles.modalBodyContent}>
              <Text style={styles.csvPreviewDesc}>
                Exported records include photo filenames and links. Download CSV + Photos, extract the ZIP, then open photos.html to browse the images. Keep the photos folder beside the CSV.
              </Text>
              <View style={styles.csvCodeBox}>
                <TextInput
                  style={styles.csvCodeText}
                  value={csvTextContent.length > 12000 ? csvTextContent.slice(0, 12000) + '\n… Preview shortened; the download includes all exported rows and photo links.' : csvTextContent}
                  multiline={true}
                  editable={false}
                  selectTextOnFocus={true}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <Pressable
                style={styles.cancelBtn}
                onPress={() => closeCsvModal()}
              >
                <Text style={styles.cancelBtnText}>Close</Text>
              </Pressable>

              <PressableScale
                style={styles.submitBtn}
                onPress={async () => { try { await downloadLogCsv(openedPlant.id + '_recorded_logs.csv', csvTextContent); } catch (error) { showAlert('Export Failed', error?.message || 'Could not save the CSV file.'); } }}
              >
                <Download size={15} color="#FFFFFF" strokeWidth={2.2} />
                <Text style={styles.submitBtnText}>CSV only</Text>
              </PressableScale>
              <PressableScale style={styles.submitBtn} onPress={async () => { try { if (csvArchive) await downloadLogArchive(openedPlant.id + '_logs_and_photos.zip', csvArchive); } catch (error) { showAlert('Export Failed', error?.message || 'Could not save photos.'); } }}>
                <Download size={15} color="#FFFFFF" />
                <Text style={styles.submitBtnText}>CSV + Photos</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </React.Fragment>
    );
  }

  function renderEditPlantModal() {
    if (!editPlantModalVisible) return null;

    return (
      <React.Fragment>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 620, maxHeight: '90%' }]}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0, paddingRight: 10 }}>
                <Text style={styles.modalTitle}>
                  {isCreatingNewPlant ? '+ Add New Crop' : `Edit Crop: ${formPlantName || 'Plant'}`}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {isCreatingNewPlant
                    ? 'Choose what you’re growing and the device that will record its readings.'
                    : 'Edit crop name, variety, zone, assigned sensor set, stage, and optimal environmental thresholds.'}
                </Text>
              </View>
              <Pressable onPress={() => setEditPlantModalVisible(false)} style={styles.closeBtn}>
                <X size={20} color={themeColors.text} />
              </Pressable>
            </View>

            {/* Modal Scrollable Body */}
            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" nestedScrollEnabled style={styles.modalBody} contentContainerStyle={[styles.modalBodyContent, { gap: 14 }]}>
              <CropPicker choice={formCropChoice} name={formPlantName} disabled={isSavingPlant}
                onChoose={chooseFormCrop} onChangeName={setFormPlantName} />
              <View>
                <Text style={styles.fieldLabel}>Assigned device</Text>
                {assignableSets.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                  {assignableSets.map(set => <PressableScale key={set.id} accessibilityRole="button"
                    accessibilityLabel={'Assign to ' + set.name} accessibilityState={{ selected: formSensorSetId === set.id }}
                    disabled={isSavingPlant} style={[styles.filterPill, { minHeight: 44, justifyContent: 'center' }, formSensorSetId === set.id && styles.filterPillActive]}
                    onPress={() => {
                      selectFormSensorSet(set);
                      setFormTimeZone(set.thresholdPolicy?.timeZone || 'Asia/Kolkata');
                    }}>
                    <Text style={[styles.filterPillText, formSensorSetId === set.id && styles.filterPillTextActive]}>{set.name}</Text>
                  </PressableScale>)}
                </View> : <PressableScale accessibilityRole="button" onPress={() => {
                  setEditPlantModalVisible(false);
                  router.push('/settings');
                }} style={[styles.filterPill, { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }]}>
                  <Text style={styles.filterPillText}>Set up a device in Settings</Text>
                </PressableScale>}
              </View>

              {/* Row 2: Category & Growing Zone */}
              <View style={styles.formRow}>
                <View style={styles.formField}>
                  <Text style={styles.fieldLabel}>Category</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g. Leafy Greens, Herbs"
                    placeholderTextColor={themeColors.textMuted}
                    value={formCategory}
                    onChangeText={setFormCategory}
                  />
                </View>
                <View style={styles.formField}>
                  <Text style={styles.fieldLabel}>Growing Zone</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g. Zone A (Bench 1-4)"
                    placeholderTextColor={themeColors.textMuted}
                    value={formZone}
                    onChangeText={setFormZone}
                  />
                </View>
              </View>

              {/* Growing system & variety */}
              <View style={styles.formRow}>
                <View style={styles.formField}>
                  <Text style={styles.fieldLabel}>Growing System</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g. Hydroponic System, NFT"
                    placeholderTextColor={themeColors.textMuted}
                    value={formGrowingSystem}
                    onChangeText={setFormGrowingSystem}
                  />
                </View>
                <View style={styles.formField}>
                  <Text style={styles.fieldLabel}>Variety (optional)</Text>
                  <TextInput style={styles.formInput} placeholder="Variety" placeholderTextColor={themeColors.textMuted}
                    value={formVariety} onChangeText={setFormVariety} />
                </View>
              </View>

              {/* Growth Stage Selector */}
              <View>
                <Text style={styles.fieldLabel}>Current Growth Stage</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 4 }}>
                  {['Germination', 'Seedling', 'Vegetative', 'Flowering', 'Fruiting', 'Harvest Ready'].map((st) => (
                    <Pressable
                      key={st}
                      style={[
                        styles.filterPill,
                        formCurrentStage === st && styles.filterPillActive,
                      ]}
                      onPress={() => setFormCurrentStage(st)}
                    >
                      <Text style={[styles.filterPillText, formCurrentStage === st && styles.filterPillTextActive]}>
                        {st}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>

              {/* Row 4: Planting Date & Harvest Cycle Days */}
              <View style={styles.formRow}>
                <View style={styles.formField}>
                  <Text style={styles.fieldLabel}>Planting Date (YYYY-MM-DD)</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={themeColors.textMuted}
                    value={formPlantingDate}
                    onChangeText={setFormPlantingDate}
                  />
                </View>
                <View style={styles.formField}>
                  <Text style={styles.fieldLabel}>Harvest Cycle (Days)</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="30"
                    placeholderTextColor={themeColors.textMuted}
                    keyboardType="numeric"
                    value={formHarvestCycleDays}
                    onChangeText={setFormHarvestCycleDays}
                  />
                </View>
              </View>

              {/* Optimal Environmental Targets */}
              {visibleMetrics.length > 0 && <View style={{ gap: 12, minWidth: 0 }}>
  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: formAutoTargets }} onPress={() => setFormAutoTargets(!formAutoTargets)} style={styles.filterPill}>
    <Text style={styles.fieldLabel}>{formAutoTargets ? '✓ Automatic plant targets' : 'Manual plant targets'} — tap to change</Text>
  </Pressable>
  <Text style={styles.modalSubtitle}>Targets follow crop name and variety first, then category. Operating presets are editable.</Text>
  <View style={styles.formRow}>
    <View style={styles.formField}><Text style={styles.fieldLabel}>Day starts (hour 0–23)</Text><TextInput style={styles.formInput} value={formDayStart} onChangeText={setFormDayStart} keyboardType="numeric" /></View>
    <View style={styles.formField}><Text style={styles.fieldLabel}>Night starts (hour 0–23)</Text><TextInput style={styles.formInput} value={formNightStart} onChangeText={setFormNightStart} keyboardType="numeric" /></View>
  </View>
  <Text style={styles.fieldLabel}>Farm time zone</Text><TextInput style={styles.formInput} value={formTimeZone} onChangeText={setFormTimeZone} autoCapitalize="none" placeholder="Asia/Kolkata" />
  {formAutoTargets ? <View style={styles.thresholdsSectionCard}>
    <Text style={styles.thresholdsSectionTitle}>{getPlantTargets({ name: formPlantName, variety: formVariety, category: formCategory }).presetLabel}</Text>
    {Object.entries(getPlantTargets({ name: formPlantName, variety: formVariety, category: formCategory }).day).filter(([key]) => visibleSensorKeys.includes(key)).map(([key, limits]) => {
      const night = getPlantTargets({ name: formPlantName, variety: formVariety, category: formCategory }).night[key];
      return <Text key={key} style={styles.modalSubtitle}>{SENSOR_CONFIG[key]?.label || key}: day {limits.min}–{limits.max} · night {night.min}–{night.max} {SENSOR_CONFIG[key]?.unit || ''}</Text>;
    })}
  </View> : <React.Fragment><View style={styles.thresholdsSectionCard}>
                <Text style={styles.thresholdsSectionTitle}>MANUAL DAYTIME TARGETS</Text>
                <View style={styles.thresholdsGrid}>
                  {visibleSensorKeys.includes('temperature') && (
                  <View style={styles.thresholdCol}>
                    <Text style={styles.thresholdInputLabel}>Temp (°C)</Text>
                    <View style={styles.thresholdMinMaxRow}>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Min"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formTempMin}
                        onChangeText={setFormTempMin}
                      />
                      <Text style={{ color: themeColors.textMuted }}>–</Text>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Max"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formTempMax}
                        onChangeText={setFormTempMax}
                      />
                    </View>
                  </View>
                  )}

                  {visibleSensorKeys.includes('humidity') && (
                  <View style={styles.thresholdCol}>
                    <Text style={styles.thresholdInputLabel}>Humidity (%)</Text>
                    <View style={styles.thresholdMinMaxRow}>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Min"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formHumMin}
                        onChangeText={setFormHumMin}
                      />
                      <Text style={{ color: themeColors.textMuted }}>–</Text>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Max"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formHumMax}
                        onChangeText={setFormHumMax}
                      />
                    </View>
                  </View>
                  )}

                  {visibleSensorKeys.includes('ph') && (
                  <View style={styles.thresholdCol}>
                    <Text style={styles.thresholdInputLabel}>pH Level</Text>
                    <View style={styles.thresholdMinMaxRow}>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Min"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formPhMin}
                        onChangeText={setFormPhMin}
                      />
                      <Text style={{ color: themeColors.textMuted }}>–</Text>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Max"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formPhMax}
                        onChangeText={setFormPhMax}
                      />
                    </View>
                  </View>
                  )}

                  {visibleSensorKeys.includes('waterTemp') && (
                  <View style={styles.thresholdCol}>
                    <Text style={styles.thresholdInputLabel}>Water Temp (°C)</Text>
                    <View style={styles.thresholdMinMaxRow}>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Min"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formWaterMin}
                        onChangeText={setFormWaterMin}
                      />
                      <Text style={{ color: themeColors.textMuted }}>–</Text>
                      <TextInput
                        style={styles.thresholdInput}
                        placeholder="Max"
                        placeholderTextColor={themeColors.textMuted}
                        keyboardType="numeric"
                        value={formWaterMax}
                        onChangeText={setFormWaterMax}
                      />
                    </View>
                  </View>
                  )}
                </View>
              </View>
    <View style={styles.thresholdsSectionCard}><Text style={styles.thresholdsSectionTitle}>OTHER DAYTIME TARGETS</Text>
    {['tds', 'waterLevel', 'lightIntensity', 'vpd'].filter(key => visibleSensorKeys.includes(key)).map((key) => { const limits = getPlantTargets({ name: formPlantName, variety: formVariety, category: formCategory }).day[key]; return <View key={key}>
      <Text style={styles.fieldLabel}>{SENSOR_CONFIG[key]?.label || key} {SENSOR_CONFIG[key]?.unit || ''}</Text><View style={styles.thresholdMinMaxRow}>
        <TextInput style={styles.thresholdInput} keyboardType="decimal-pad" value={String(formDayExtras[key]?.min ?? limits.min)} onChangeText={(value) => setFormDayExtras((previous) => ({ ...previous, [key]: { min: value, max: previous[key]?.max ?? limits.max } }))} />
        <Text style={styles.modalSubtitle}>to</Text>
        <TextInput style={styles.thresholdInput} keyboardType="decimal-pad" value={String(formDayExtras[key]?.max ?? limits.max)} onChangeText={(value) => setFormDayExtras((previous) => ({ ...previous, [key]: { max: value, min: previous[key]?.min ?? limits.min } }))} />
      </View></View>; })}
    </View>
    <View style={styles.thresholdsSectionCard}><Text style={styles.thresholdsSectionTitle}>MANUAL NIGHTTIME TARGETS</Text>
      {Object.entries(getPlantTargets({ name: formPlantName, variety: formVariety, category: formCategory }).night).filter(([key]) => visibleSensorKeys.includes(key)).map(([key, limits]) => <View key={key}>
        <Text style={styles.fieldLabel}>{SENSOR_CONFIG[key]?.label || key} {SENSOR_CONFIG[key]?.unit || ''}</Text><View style={styles.thresholdMinMaxRow}>
          <TextInput style={styles.thresholdInput} keyboardType="decimal-pad" value={String(formNightTargets[key]?.min ?? limits.min)} onChangeText={(value) => setFormNightTargets((previous) => ({ ...previous, [key]: { min: value, max: previous[key]?.max ?? limits.max } }))} />
          <Text style={styles.modalSubtitle}>to</Text>
          <TextInput style={styles.thresholdInput} keyboardType="decimal-pad" value={String(formNightTargets[key]?.max ?? limits.max)} onChangeText={(value) => setFormNightTargets((previous) => ({ ...previous, [key]: { max: value, min: previous[key]?.min ?? limits.min } }))} />
        </View></View>)}
    </View></React.Fragment>}
</View>}

              {/* Image URL & Notes */}
              <View>
                <Text style={styles.fieldLabel}>Image URL (Optional)</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="https://images.unsplash.com/..."
                  placeholderTextColor={themeColors.textMuted}
                  value={formImageUrl}
                  onChangeText={setFormImageUrl}
                />
              </View>

              <View>
                <Text style={styles.fieldLabel}>Crop Notes / Comments</Text>
                <TextInput
                  style={[styles.formInput, { height: 70, textAlignVertical: 'top' }]}
                  placeholder="Cultivation parameters, observations, notes..."
                  placeholderTextColor={themeColors.textMuted}
                  multiline
                  value={formNotes}
                  onChangeText={setFormNotes}
                />
              </View>
            </ScrollView>

            {/* Modal Footer */}
            <View style={styles.modalFooter}>
              <Pressable
                style={styles.cancelBtn}
                onPress={() => setEditPlantModalVisible(false)}
                disabled={isSavingPlant}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>

              <PressableScale
                style={[styles.submitBtn, (isSavingPlant || !formPlantName.trim() || (isCreatingNewPlant && !formAssignedSet)) && styles.actionBtnDisabled]}
                onPress={handleSavePlant}
                disabled={isSavingPlant || !formPlantName.trim() || (isCreatingNewPlant && !formAssignedSet)}
                accessibilityRole="button"
                activeScale={0.97}
              >
                {isSavingPlant ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Check size={16} color="#FFFFFF" strokeWidth={2.4} />
                )}
                <Text style={styles.submitBtnText}>
                  {isSavingPlant ? 'Saving…' : width < 600 ? 'Save plant' : isCreatingNewPlant ? 'Save & Register Crop' : 'Save Changes'}
                </Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </React.Fragment>
    );
  }
}

// =========================================================================
// SUBCOMPONENTS
// =========================================================================

// 1. Plant Item Catalog Card (for the main list of plant items)
function PlantItemCatalogCard({ plant, colors, cardWidth, showPh, onOpenRecord, onEdit, onDelete }) {
  const styles = stylesItemCard(colors, cardWidth);

  return (
    <View style={styles.card}>
      <PressableScale onPress={onOpenRecord} activeScale={0.99}>
        <View style={styles.imageWrap}>
          <SafeImage source={getCropImage(plant.name) ?? (plant.imageUrl ? { uri: plant.imageUrl } : undefined)} style={styles.image} resizeMode="cover" />
          <View style={styles.imageTopRow}>
            <View style={styles.stageBadge}>
              <Text style={styles.stageText}>{plant.currentStage}</Text>
            </View>
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryText} numberOfLines={1}>{plant.category}</Text>
            </View>
          </View>
        </View>

        <View style={styles.content}>
          <Text style={styles.plantTitle} numberOfLines={1}>{plant.name}</Text>
          <Text style={styles.plantVariety} numberOfLines={1}>
            {plant.variety} • <Text style={styles.plantZone}>📍 {plant.zone}</Text>
          </Text>

          {/* Assigned Sensor Set & Growing System Badge */}
          <View style={styles.sensorSetTagRow}>
            <View style={styles.systemTag}>
              <Cpu size={10} color={colors.primary} />
              <Text style={styles.systemTagText} numberOfLines={1}>
                {plant.growingSystem || 'Hydroponic System'}
              </Text>
            </View>
            <View style={styles.sensorSetIdTag}>
              <Text style={styles.sensorSetIdText}>{(plant.sensorSetId || 'set-main').toUpperCase()}</Text>
            </View>
          </View>

          <Text style={styles.plantNotes} numberOfLines={2}>
            {plant.notes}
          </Text>

          {/* Telemetry Summary Stats Badges */}
          <View style={styles.statsRow}>
            <View style={styles.statChip}>
              <Calendar size={11} color={colors.primary} />
              <Text style={styles.statChipText}>Daily Logs</Text>
            </View>
            <View style={styles.statChip}>
              <Camera size={11} color="#3B82F6" />
              <Text style={styles.statChipText}>Photos</Text>
            </View>
            {showPh && plant.optimalThresholds?.ph && (
            <View style={styles.statChip}>
              <Sparkles size={11} color="#10B981" />
              <Text style={styles.statChipText}>pH {plant.optimalThresholds?.ph?.min}–{plant.optimalThresholds?.ph?.max}</Text>
            </View>
            )}
          </View>
        </View>
      </PressableScale>

      {/* Action Buttons Row: Open Record + Edit + Delete Item Entirely */}
      <View style={styles.cardBottomActionRow}>
        <PressableScale
          style={styles.openBtnRow}
          onPress={onOpenRecord}
          activeScale={0.96}
        >
          <Text style={styles.openBtnText}>Open Record</Text>
          <ChevronRight size={15} color={colors.primary} />
        </PressableScale>

        <View style={styles.cardRightActionButtons}>
          <PressableScale
            style={styles.editCardBtn}
            onPress={(e) => {
              e?.stopPropagation?.();
              onEdit?.();
            }}
            activeScale={0.92}
          >
            <Edit3 size={12} color={colors.primary} />
            <Text style={styles.editCardBtnText}>Edit</Text>
          </PressableScale>

          <PressableScale
            style={styles.deleteCardBtn}
            onPress={(e) => {
              e?.stopPropagation?.();
              onDelete?.();
            }}
            activeScale={0.92}
          >
            <Trash2 size={12} color="#EF4444" />
            <Text style={styles.deleteCardBtnText}>Delete</Text>
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

// 2. Day-Wise Log Record Card (showing day date, database sensor readings, and attached photos)
function DayLogRecordCard({
  dayLog,
  plantProfile,
  colors,
  windowWidth,
  visibleMetrics,
  showCompliance,
  onInspectTelemetry,
  onInspectPhoto,
  onEditPhoto,
  onDownloadDay,
  downloadingDay,
  onAttachPhoto,
  onDeleteLog,
}) {
  const styles = stylesDayCard(colors, windowWidth);
  const seasonEmoji =
    dayLog.season === 'Spring' ? '🌸' : dayLog.season === 'Summer' ? '☀️' : dayLog.season === 'Autumn' ? '🍁' : '❄️';

  const hasPhotos = dayLog.photos && dayLog.photos.length > 0;
  const missingMetrics = visibleMetrics.filter(metric => dayLog.missingMetrics?.includes(metric.key));

  return (
    <View style={styles.card}>
      {/* Day Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.dayBadgeGroup}>
          <View style={styles.dayPill}>
            <Text style={styles.dayPillText}>Day {dayLog.dayNumber}</Text>
          </View>
          <Text style={styles.dateText}>{dayLog.formattedDate}</Text>
          <View style={styles.stagePill}>
            <Text style={styles.stagePillText}>
              {seasonEmoji} {dayLog.stage}
            </Text>
          </View>

          {/* Assigned Sensor Set & Zone */}
          <View style={styles.sensorSetDayBadge}>
            <Text style={styles.sensorSetDayBadgeText}>
              📍 {dayLog.zone || plantProfile?.zone || 'Zone A'}
            </Text>
          </View>

          {/* Telemetry Provenance: Hardware vs Simulated Demo vs Cloud */}
          {dayLog.source === 'hardware' ? (
            <View style={styles.provenanceHardware}>
              <Activity size={10} color="#10B981" />
              <Text style={styles.provenanceHardwareText}>LIVE HARDWARE</Text>
            </View>
          ) : dayLog.source === 'simulated' || dayLog.isSimulated ? (
            <View style={styles.provenanceSimulated}>
              <AlertTriangle size={10} color="#F59E0B" />
              <Text style={styles.provenanceSimulatedText}>SIMULATED DEMO</Text>
            </View>
          ) : (
            <View style={styles.provenanceCloud}>
              <Database size={10} color="#3B82F6" />
              <Text style={styles.provenanceCloudText}>CLOUD RECORD</Text>
            </View>
          )}

          {/* Partial sensor reporting badge */}
          {dayLog.loggingStatus === 'partial' && missingMetrics.length > 0 && (
            <View style={styles.partialBadge}>
              <Text style={styles.partialBadgeText}>
                ⚠️ Partial ({missingMetrics.map(metric => metric.short).join(', ')} offline)
              </Text>
            </View>
          )}
        </View>

        <View style={styles.statusGroup}>
          <PressableScale style={[styles.attachPhotoBtn, { minHeight: 44 }]} disabled={downloadingDay} onPress={onDownloadDay} accessibilityLabel={'Download record for ' + dayLog.formattedDate}>
            {downloadingDay ? <ActivityIndicator size="small" color={colors.primary} /> : <Download size={13} color={colors.primary} />}
            <Text style={styles.attachPhotoBtnText}>{downloadingDay ? 'Downloading…' : 'Download day'}</Text>
          </PressableScale>
          {showCompliance && (
          <View style={[styles.statusBadge, dayLog.isOptimal ? styles.statusOptimal : styles.statusDeviation]}>
            <Text style={[styles.statusBadgeText, dayLog.isOptimal ? styles.statusTextOptimal : styles.statusTextDeviation]}>
              {dayLog.isOptimal ? '✓ OPTIMAL' : '⚠ OFF-TARGET'}
            </Text>
          </View>
          )}
          {onDeleteLog && (
            <PressableScale
              style={styles.deleteDayBtn}
              onPress={onDeleteLog}
              activeScale={0.92}
            >
              <Trash2 size={13} color="#EF4444" />
            </PressableScale>
          )}
        </View>
      </View>

      {/* Database Sensor Telemetry Readings Row for this Day */}
      {visibleMetrics.length > 0 && <PressableScale style={styles.readingsSection} onPress={onInspectTelemetry} activeScale={0.99}>
        <View style={styles.readingsHeaderRow}>
          <View style={styles.telemetryTagGroup}>
            <View style={[styles.telemetryTag, dayLog.isAutomatedDailyAvg && styles.telemetryTagDailyAvg]}>
              <Activity size={12} color={dayLog.isAutomatedDailyAvg ? '#10B981' : colors.primary} />
              <Text style={[styles.telemetryTagText, dayLog.isAutomatedDailyAvg && styles.telemetryTagTextDailyAvg]}>
                {dayLog.isAutomatedDailyAvg ? `AUTOMATED DAILY AVERAGE (${dayLog.sampleCount || 1} SAMPLES)` : dayLog.isSimulated ? 'SIMULATED TELEMETRY' : 'DATABASE TELEMETRY RECORD'}
              </Text>
            </View>
            {dayLog.isFirestoreSynced ? (
              <View style={styles.firestorePill}>
                <Database size={10} color="#10B981" />
                <Text style={styles.firestorePillText}>FIRESTORE</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.inspectHint}>View readings →</Text>
        </View>

        <View style={styles.metricsStrip}>
          {visibleMetrics.map(metric => {
            const Icon = metric.icon;
            return (
              <View key={metric.key} style={styles.metricItem}>
                <View style={styles.metricItemTop}>
                  <Icon size={12} color={metric.color} />
                  <Text style={styles.metricLabel}>{metric.short}</Text>
                </View>
                <Text style={styles.metricVal}>{formatLogReading(dayLog.readings?.[metric.key], metric)}</Text>
              </View>
            );
          })}
        </View>
      </PressableScale>}

      {/* PHOTOS ATTACHED TO THIS DAY */}
      <View style={styles.photosSection}>
        {hasPhotos ? (
          <View style={styles.attachedPhotosContainer}>
            <View style={styles.attachedPhotosHeader}>
              <Camera size={13} color={colors.primary} />
              <Text style={styles.attachedPhotosTitle}>
                Canopy Photos Attached to {dayLog.formattedDate} ({dayLog.photos.length})
              </Text>
            </View>

            <View style={styles.photosRow}>
              {dayLog.photos.map((photo) => (
                <PressableScale
                  key={photo.id}
                  style={styles.attachedPhotoCard}
                  onPress={() => onInspectPhoto(photo)}
                  activeScale={0.98}
                >
                  <SafeImage source={{ uri: photo.imageUrl }} style={styles.attachedPhotoImg} resizeMode="cover" />
                  <View style={styles.attachedPhotoOverlay}>
                    <View style={styles.photoStageBadge}>
                      <Text style={styles.photoStageText}>{photo.stage}</Text>
                    </View>
                    <Text style={styles.photoTapText}>Tap to inspect</Text>
                  </View>
                  <Pressable style={[styles.attachPhotoBtn, { minHeight: 44 }]} onPress={event => { event.stopPropagation(); onEditPhoto(photo); }} accessibilityLabel="Edit this log photo"><Edit3 size={13} color={colors.primary} /><Text style={styles.attachPhotoBtnText}>Edit photo</Text></Pressable>
                  {photo.notes ? (
                    <Text style={styles.photoNotes} numberOfLines={2}>
                      {photo.notes}
                    </Text>
                  ) : null}
                </PressableScale>
              ))}
            </View>
          </View>
        ) : (
          <View style={styles.noPhotoRow}>
            <Text style={styles.noPhotoText}>No photo attached to this day yet</Text>
            <PressableScale style={styles.attachPhotoBtn} onPress={onAttachPhoto} activeScale={0.96}>
              <Camera size={13} color={colors.primary} />
              <Text style={styles.attachPhotoBtnText}>+ Add Entry to Day {dayLog.dayNumber}</Text>
            </PressableScale>
          </View>
        )}
      </View>
    </View>
  );
}

// 3. 9-Point Metric Card
function MetricCard({ icon: Icon, label, value, color, colors }) {
  return (
    <View style={stylesMetric(colors).card}>
      <View style={[stylesMetric(colors).iconWrap, { backgroundColor: color + '15' }]}>
        <Icon size={18} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={stylesMetric(colors).label}>{label}</Text>
        <Text style={stylesMetric(colors).value}>{value}</Text>
      </View>
    </View>
  );
}

// =========================================================================
// STYLES
// =========================================================================

const stylesMetric = (colors) =>
  StyleSheet.create({
    card: {
      flex: 1,
      minWidth: '46%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 10,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    iconWrap: {
      width: 36,
      height: 36,
      borderRadius: 10,
      justifyContent: 'center',
      alignItems: 'center',
    },
    label: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '600',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    value: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
      marginTop: 2,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
  });

const stylesItemCard = (colors, cardWidth) =>
  StyleSheet.create({
    card: {
      width: cardWidth,
      minWidth: 0,
      flexGrow: 0,
      flexShrink: 0,
      borderRadius: borderRadius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
      overflow: 'hidden',
      ...Platform.select({
        web: {
          boxShadow: '0 4px 18px rgba(0, 0, 0, 0.05)',
          cursor: 'pointer',
        },
      }),
    },
    imageWrap: {
      width: '100%',
      height: 180,
      position: 'relative',
      backgroundColor: colors.surfaceLight,
    },
    image: {
      width: '100%',
      height: '100%',
    },
    imageTopRow: {
      position: 'absolute',
      top: 10,
      left: 10,
      right: 10,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 6,
    },
    stageBadge: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: borderRadius.sm,
      backgroundColor: 'rgba(16, 185, 129, 0.92)',
    },
    stageText: {
      fontSize: 12,
      fontWeight: '800',
      color: '#FFFFFF',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    categoryBadge: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: borderRadius.sm,
      backgroundColor: 'rgba(0, 0, 0, 0.65)',
      maxWidth: '55%',
    },
    categoryText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#FFFFFF',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    content: {
      padding: 16,
      gap: 6,
    },
    plantTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.3,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    plantVariety: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    plantZone: {
      color: colors.primary,
      fontWeight: '700',
    },
    plantNotes: {
      fontSize: 14,
      color: colors.textSecondary,
      lineHeight: 18,
      marginTop: 2,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    statsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 6,
      marginBottom: 6,
    },
    statChip: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3.5,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    statChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetTagRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 4,
      marginBottom: 2,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap'
    },
    systemTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      maxWidth: '75%',
    },
    systemTagText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetIdTag: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.primary + '15',
    },
    sensorSetIdText: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    cardBottomActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingBottom: 14,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: 8,
      flexWrap: 'wrap',
    },
    openBtnRow: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    openBtnText: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    cardRightActionButtons: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap'
    },
    editCardBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4.5,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.primary + '18',
      borderWidth: 1,
      borderColor: colors.primary + '30',
    },
    editCardBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    deleteCardBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4.5,
      borderRadius: borderRadius.sm,
      backgroundColor: '#EF444415',
      borderWidth: 1,
      borderColor: '#EF444430',
    },
    deleteCardBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#EF4444',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
  });

const stylesDayCard = (colors, windowWidth) =>
  StyleSheet.create({
    card: {
      borderRadius: borderRadius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
      padding: 14,
      gap: 12,
      marginBottom: 12,
      ...Platform.select({
        web: {
          boxShadow: '0 3px 12px rgba(0, 0, 0, 0.03)',
        },
      }),
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    dayBadgeGroup: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    dayPill: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.primary + '18',
    },
    dayPillText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dateText: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    stagePill: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    stagePillText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetDayBadge: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    sensorSetDayBadgeText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    provenanceHardware: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: '#10B98118',
      borderWidth: 1,
      borderColor: '#10B98140',
    },
    provenanceHardwareText: {
      fontSize: 10,
      fontWeight: '800',
      color: '#10B981',
      letterSpacing: 0.3,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    provenanceSimulated: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: '#F59E0B18',
      borderWidth: 1,
      borderColor: '#F59E0B40',
    },
    provenanceSimulatedText: {
      fontSize: 10,
      fontWeight: '800',
      color: '#F59E0B',
      letterSpacing: 0.3,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    provenanceCloud: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: '#3B82F618',
      borderWidth: 1,
      borderColor: '#3B82F640',
    },
    provenanceCloudText: {
      fontSize: 10,
      fontWeight: '800',
      color: '#3B82F6',
      letterSpacing: 0.3,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    partialBadge: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: '#EF444415',
      borderWidth: 1,
      borderColor: '#EF444430',
    },
    partialBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      color: '#EF4444',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    deleteDayBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: '#EF444415',
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: 6,
    },
    statusGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap'
    },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
    },
    statusOptimal: {
      backgroundColor: '#10B98118',
    },
    statusDeviation: {
      backgroundColor: '#F59E0B18',
    },
    statusBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    statusTextOptimal: {
      color: '#10B981',
    },
    statusTextDeviation: {
      color: '#F59E0B',
    },
    readingsSection: {
      backgroundColor: colors.surfaceLight,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 8,
      ...Platform.select({
        web: { cursor: 'pointer' },
      }),
    },
    readingsHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap',
      gap: 8
    },
    telemetryTagGroup: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexWrap: 'wrap',
    },
    telemetryTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,

      minWidth: 0,
      maxWidth: '100%',
      flex: 1
    },
    telemetryTagDailyAvg: {
      backgroundColor: '#10B98118',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    telemetryTagText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 0.6,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    telemetryTagTextDailyAvg: {
      color: '#10B981',
      fontWeight: '800',
    },
    firestorePill: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 5,
      paddingVertical: 1.5,
      borderRadius: 4,
      backgroundColor: '#10B98114',
      borderWidth: 1,
      borderColor: '#10B98133',
    },
    firestorePillText: {
      fontSize: 10,
      fontWeight: '800',
      color: '#10B981',
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    inspectHint: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '600',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    metricsStrip: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    metricItem: {
      flex: 1,
      minWidth: windowWidth >= 768 ? 95 : 75,
      maxWidth: windowWidth >= 768 ? 140 : '32%',
      backgroundColor: colors.surface,
      borderRadius: borderRadius.sm,
      paddingVertical: 6,
      paddingHorizontal: 6,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 2,
    },
    metricItemTop: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    metricLabel: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '600',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    metricVal: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.text,
      marginTop: 2,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    photosSection: {
      borderTopWidth: 1,
      borderTopColor: colors.border + '60',
      paddingTop: 8,
    },
    attachedPhotosContainer: {
      gap: 8,
    },
    attachedPhotosHeader: {
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap'
    },
    attachedPhotosTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    photosRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    attachedPhotoCard: {
      width: windowWidth < 500 ? '100%' : windowWidth < 768 ? 220 : 200,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      paddingBottom: 6,
      ...Platform.select({
        web: {
          cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
        },
      }),
    },
    attachedPhotoImg: {
      width: '100%',
      height: windowWidth < 500 ? 150 : 120,
      backgroundColor: colors.border,
    },
    attachedPhotoOverlay: {
      minWidth: 0, maxWidth: '100%', flexWrap: 'wrap', gap: 6,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 6,
      paddingTop: 4,
    },
    photoStageBadge: {
      minWidth: 0, maxWidth: '100%', flexShrink: 1,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    photoStageText: {
      fontSize: 12,
      fontWeight: '800',
      color: '#FFFFFF',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    photoTapText: {
      fontSize: 12,
      color: colors.textMuted,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    photoNotes: {
      fontSize: 12,
      color: colors.textSecondary,
      paddingHorizontal: 6,
      marginTop: 3,
      lineHeight: 14,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    noPhotoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      paddingVertical: 2,
    },
    noPhotoText: {
      fontSize: 13,
      color: colors.textMuted,
      fontStyle: 'italic',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    attachPhotoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      ...Platform.select({
        web: { cursor: 'pointer' },
      }),
    },
    attachPhotoBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
  });

const createStyles = (colors, windowWidth) =>
  StyleSheet.create({
    container: {
      flex: 1,

      minWidth: 0,
      maxWidth: '100%'
    },
    scrollView: {
      flex: 1,

      minWidth: 0,
      maxWidth: '100%',
      width: '100%'
    },
    scrollContent: {
      paddingHorizontal: windowWidth < 360 ? 12 : windowWidth < 768 ? 16 : 24,
      paddingTop: windowWidth >= 768 ? 24 : 16,
      paddingBottom: 40,

      minWidth: 0,
      maxWidth: '100%',
      width: '100%'
    },
    header: {
      flexDirection: windowWidth >= 768 ? 'row' : 'column',
      justifyContent: 'space-between',
      alignItems: windowWidth >= 768 ? 'flex-start' : 'stretch',
      gap: 16,
      marginBottom: 20,
    },
    headerTextWrap: {
      flex: 1,

      minWidth: 0,
      maxWidth: '100%'
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',

      minWidth: 0,
      maxWidth: '100%'
    },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 11,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary,
      ...Platform.select({
        web: {
          boxShadow: '0 8px 20px rgba(16, 185, 129, 0.3)',
          cursor: 'pointer',
        },
      }),
    },
    addBtnText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    newCropBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 15,
      paddingVertical: 11,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary,
      ...Platform.select({
        web: {
          boxShadow: '0 8px 20px rgba(16, 185, 129, 0.3)',
          cursor: 'pointer',
        },
      }),
    },
    newCropBtnText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    restoreBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1.5,
      borderColor: colors.primary,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)',
          cursor: 'pointer',
        },
      }),
    },
    restoreBtnText: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    syncBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: borderRadius.md,
      backgroundColor: colors.adapt('#059669', colors.primary),
      ...Platform.select({
        web: {
          boxShadow: '0 4px 14px rgba(5, 150, 105, 0.25)',
          cursor: 'pointer',
        },
      }),
    },
    syncBtnDisabled: {
      opacity: 0.6,
    },
    syncBtnText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    catalogSearchCard: {
      backgroundColor: colors.surface,
      borderRadius: borderRadius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 10,
      marginBottom: 20,
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchInput: {
      flex: 1,
      color: colors.text,
      fontSize: 14,
      padding: 0,
      ...Platform.select({
        web: { outlineStyle: 'none' },
      }),

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    catalogCountText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    plantItemsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-start',
      gap: 16,
    },
    // Opened Plant Page Styles
    backNavRow: {
      flexDirection: windowWidth >= 768 ? 'row' : 'column',
      justifyContent: 'space-between',
      alignItems: windowWidth >= 768 ? 'center' : 'stretch',
      gap: 12,
      marginBottom: 16,
    },
    backButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignSelf: 'flex-start',
      ...Platform.select({
        web: { cursor: 'pointer' },
      }),
    },
    backButtonText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    topRightActions: {
      flexDirection: 'row',
      gap: 10,
      alignItems: 'center',
      flexWrap: 'wrap',
      width: windowWidth >= 768 ? 'auto' : '100%',
    },
    openedPlantHero: {
      borderRadius: borderRadius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.adapt('rgba(16, 185, 129, 0.35)', colors.border),
      padding: windowWidth >= 768 ? 20 : 16,
      marginBottom: 20,
      ...Platform.select({
        web: {
          boxShadow: '0 6px 24px rgba(0, 0, 0, 0.05)',
        },
      }),
    },
    openedPlantHeroTop: {
      flexDirection: windowWidth >= 768 ? 'row' : 'column',
      gap: 18,
      alignItems: windowWidth >= 768 ? 'center' : 'stretch',
      marginBottom: 16,
    },
    openedPlantHeroImage: {
      width: windowWidth >= 768 ? 160 : '100%',
      height: windowWidth >= 768 ? 140 : 180,
      borderRadius: borderRadius.lg,
      backgroundColor: colors.surfaceLight,
    },
    openedPlantHeroDetails: {
      flex: 1,
      gap: 4,
    },
    heroBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 2,
      flexWrap: 'wrap',
    },
    categoryBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.primary + '18',
    },
    categoryBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    stageBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    stageBadgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    databaseBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    databaseBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    heroTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexWrap: 'wrap',
    },
    openedPlantHeroTitle: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.4,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    heroEditPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3.5,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.primary + '18',
      borderWidth: 1,
      borderColor: colors.primary + '35',
    },
    heroEditPillText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    openedPlantHeroVariety: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    highlightText: {
      color: colors.primary,
      fontWeight: '700',
    },
    openedPlantMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      marginTop: 4,
      marginBottom: 4,
    },
    metaRowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    metaRowText: {
      fontSize: 13,
      color: colors.textSecondary,
      fontWeight: '500',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    openedPlantNotes: {
      fontSize: 14,
      color: colors.textSecondary,
      lineHeight: 18,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    openedPlantStatsStrip: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    openedPlantStatItem: {
      flex: 1,
      minWidth: windowWidth >= 768 ? 95 : 80,
      backgroundColor: colors.surfaceLight,
      borderRadius: borderRadius.md,
      paddingVertical: 9,
      paddingHorizontal: 8,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    openedPlantStatLabel: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    openedPlantStatValue: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    // Filter Card Styles
    filterCard: {
      backgroundColor: colors.surface,
      borderRadius: borderRadius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 12,
      marginBottom: 16,
    },
    filterSubRow: {
      gap: 6,
    },
    filterRowLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    filterScrollRow: {
      flexDirection: 'row',
      gap: 8,
      alignItems: 'center',
    },
    filterPill: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      ...Platform.select({
        web: { cursor: 'pointer' },
      }),

      minWidth: 0,
      maxWidth: '100%'
    },
    filterPillActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    filterPillText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    filterPillTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    dayWiseHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    dayWiseTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.3,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dayWiseSub: {
      fontSize: 13,
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dayWiseList: {
      gap: 10,
    },
    loadMoreBtn: {
      paddingVertical: 14,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 8,
      ...Platform.select({
        web: { cursor: 'pointer' },
      }),
    },
    loadMoreBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    emptyState: {
      paddingVertical: 50,
      paddingHorizontal: 20,
      alignItems: 'center',
      borderRadius: borderRadius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,
    },
    emptyTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    emptySub: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
      maxWidth: 380,
      lineHeight: 18,

      flexShrink: 1,
      minWidth: 0
    },
    emptyActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary,
      marginTop: 8,
    },
    emptyActionText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    // Modal Styles
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.65)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: windowWidth < 600 ? 8 : 20,
    },
    modalCard: {
      width: '100%',
      maxWidth: 640,
      maxHeight: '100%',
      backgroundColor: colors.surface,
      borderRadius: borderRadius.xl,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',

      minWidth: 0,
      height: windowWidth < 600 ? '96%' : undefined
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: windowWidth < 600 ? 14 : 20,
      paddingTop: 18,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,

      gap: 8
    ,
      minWidth: 0,
      flexShrink: 0
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.text,

      flexShrink: 1
    ,
      minWidth: 0,
      maxWidth: '100%'
    },
    modalSubtitle: {
      fontSize: 13,
      color: colors.textSecondary,
      marginTop: 2,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    closeBtn: {
      flexShrink: 0,
      padding: 8,
    },
    modalBody: {
      flexGrow: windowWidth < 600 ? 1 : 0,

      flexShrink: 1, minWidth: 0, minHeight: 0
    ,
      maxWidth: '100%',
      flex: windowWidth < 600 ? 1 : undefined
    },
    modalBodyContent: {
      padding: windowWidth < 600 ? 14 : 20,
      gap: 16,

      minWidth: 0,
      maxWidth: '100%',
      width: '100%'
    },
    plantTargetScroll: {
      flexDirection: 'row',
      gap: 8,
      paddingVertical: 4,
    },
    plantTargetPill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    plantTargetPillActive: {
      backgroundColor: colors.primary + '18',
      borderColor: colors.primary,
    },
    plantTargetText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    plantTargetTextActive: {
      color: colors.primary,
      fontWeight: '800',
    },
    datePickerWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,

      flexWrap: 'wrap'
    ,
      minWidth: 0,
      maxWidth: '100%'
    },
    dateInput: {
      fontSize: 14,
      color: colors.text,
      fontWeight: '700',
      flex: 1,
      padding: 0,
      ...Platform.select({
        web: { outlineStyle: 'none' },
      }),

      minWidth: 0
    ,
      flexBasis: 120,
      flexShrink: 1,
      maxWidth: '100%'
    },
    dateHint: {
      fontSize: 12,
      color: colors.textMuted,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    photoUploadArea: {
      borderRadius: borderRadius.lg,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.primary + '60',
      backgroundColor: colors.surfaceLight,
      overflow: 'hidden',
    },
    previewContainer: {
      width: '100%',
      height: 220,
      position: 'relative',
    },
    previewImg: {
      width: '100%',
      height: '100%',
    },
    previewActions: {
      position: 'absolute',
      bottom: 10,
      left: 10,
      right: 10,
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 10,
    },
    replaceBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: borderRadius.sm,
      backgroundColor: 'rgba(0,0,0,0.7)',
    },
    replaceBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    pickButtonsContainer: {
      flexDirection: 'row',
      padding: 16,
      gap: 12,
    },
    pickButton: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 20,
      paddingHorizontal: 8,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 6,
    },
    pickIconBadge: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.primary + '18',
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 4,
    },
    pickTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
      textAlign: 'center',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    pickSub: {
      fontSize: 12,
      color: colors.textMuted,
      textAlign: 'center',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    inputGroup: {
      gap: 6,
    },
    inputLabel: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    textInput: {
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceLight,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.text,
      fontSize: 15,
      ...Platform.select({
        web: { outlineStyle: 'none' },
      }),

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    textArea: {
      minHeight: 68,
      textAlignVertical: 'top',
    },
    stageRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    stageBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    stageBtnSelected: {
      backgroundColor: colors.primary + '20',
      borderColor: colors.primary,
    },
    stageBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    stageBtnTextSelected: {
      color: colors.primary,
      fontWeight: '700',
    },
    readingsToLock: {
      padding: 12,
      borderRadius: borderRadius.md,
      backgroundColor: colors.isDarkMode ? 'rgba(16, 185, 129, 0.08)' : 'rgba(14, 79, 59, 0.05)',
      borderWidth: 1,
      borderColor: colors.isDarkMode ? 'rgba(16, 185, 129, 0.2)' : 'rgba(14, 79, 59, 0.15)',
      gap: 8,
    },
    readingsToLockHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,

      minWidth: 0,
      maxWidth: '100%'
    },
    readingsToLockTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    readingsGridPreview: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    readingMiniBadge: {
      fontSize: 12,
      color: colors.textSecondary,
      fontWeight: '600',
      backgroundColor: colors.surface,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      borderWidth: 1,
      borderColor: colors.border,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    modalFooter: {
      flexShrink: 0,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
      paddingHorizontal: windowWidth < 600 ? 14 : 20,
      paddingVertical: 14,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surfaceLight,

      flexWrap: 'wrap'
    },
    cancelBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.border,

      minWidth: 0
    ,
      maxWidth: '100%',
      flex: 1,
      flexBasis: 0,
      minHeight: 44,
      justifyContent: 'center'
    },
    cancelBtnText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    submitBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary,

      minWidth: 0, flex: 1
    ,
      maxWidth: '100%',
      flexBasis: 0,
      minHeight: 44,
      justifyContent: 'center'
    },
    submitBtnDisabled: {
      opacity: 0.5,
    },
    submitBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: '#FFFFFF',

      flexShrink: 1, textAlign: 'center'
    ,
      minWidth: 0,
      maxWidth: '100%'
    },
    inspectImg: {
      width: '100%',
      height: 260,
      borderRadius: borderRadius.lg,
      backgroundColor: colors.surfaceLight,
    },
    inspectStageRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap',
      gap: 8
    },
    cardStageBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.primary,
    },
    cardStageText: {
      fontSize: 13,
      fontWeight: '800',
      color: '#FFFFFF',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    seasonInspectBadge: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    seasonInspectText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    inspectTimestamp: {
      fontSize: 13,
      color: colors.textMuted,
      fontWeight: '500',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    inspectNotesCard: {
      padding: 12,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 4,
    },
    inspectNotesLabel: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.6,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    inspectNotesText: {
      fontSize: 14,
      color: colors.text,
      lineHeight: 19,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    syncStatusHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 8,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap'
    },
    readingsSectionTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
      marginTop: 4,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    inspectMetricsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },

    // =========================================================================
    // AUTOMATED DAILY SENSOR LOGGER STYLES
    // =========================================================================
    dailyLoggerPanel: {
      borderRadius: borderRadius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.isDarkMode ? '#10B98133' : '#10B98126',
      padding: 16,
      marginBottom: 16,
      gap: 12,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(16, 185, 129, 0.06)',
        },
      }),
    },
    dailyLoggerTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
    },
    dailyLoggerTitleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      minWidth: 0,
      maxWidth: '100%',
      flex: 1
    },
    dailyLoggerPulseDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#10B981',
    },
    dailyLoggerTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 0.8,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dailyLoggerBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    sampleCountPill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    sampleCountPillText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    firestoreStatusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
    },
    firestoreStatusPillActive: {
      backgroundColor: '#10B98114',
      borderColor: '#10B98133',
    },
    firestoreStatusText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    firestoreStatusTextActive: {
      color: '#10B981',
      fontWeight: '800',
    },
    dailyLoggerDesc: {
      fontSize: 13,
      color: colors.textSecondary,
      lineHeight: 18,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dailyLoggerAveragesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    dailyAvgChip: {
      flex: 1,
      minWidth: windowWidth >= 768 ? 100 : 80,
      backgroundColor: colors.surfaceLight,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 2,
    },
    dailyAvgChipLabel: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.6,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dailyAvgChipVal: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dailyAvgChipRange: {
      fontSize: 10.5,
      fontWeight: '600',
      color: colors.textMuted,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dailyLoggerActionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,

      minWidth: 0,
      maxWidth: '100%'
    },
    dailyLoggerSyncBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary,
      ...Platform.select({
        web: { cursor: 'pointer' },
      }),

      maxWidth: '100%', minWidth: 0
    },
    dailyLoggerSyncBtnDisabled: {
      opacity: 0.6,
    },
    dailyLoggerSyncBtnText: {
      fontSize: 12.5,
      fontWeight: '800',
      color: '#FFFFFF',

      flexShrink: 1, textAlign: 'center'
    ,
      minWidth: 0,
      maxWidth: '100%'
    },
    dailyLoggerBatchBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,
      ...Platform.select({
        web: { cursor: 'pointer' },
      }),

      minWidth: 0,
      maxWidth: '100%'
    },
    dailyLoggerBatchBtnText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    catalogAutoLogBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.isDarkMode ? '#10B98133' : '#10B98126',
      marginBottom: 16,
    },
    catalogAutoLogLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      minWidth: 0,
      maxWidth: '100%',
      flex: 1
    },
    catalogAutoLogTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    catalogAutoLogPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 4,
      backgroundColor: '#10B98114',
      borderWidth: 1,
      borderColor: '#10B98133',

      minWidth: 0,
      maxWidth: '100%'
    },
    catalogAutoLogPillText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: '#10B981',
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    autoDailyModalBadge: {
      padding: 12,
      borderRadius: borderRadius.md,
      backgroundColor: colors.isDarkMode ? 'rgba(16, 185, 129, 0.08)' : 'rgba(14, 79, 59, 0.06)',
      borderWidth: 1,
      borderColor: colors.isDarkMode ? 'rgba(16, 185, 129, 0.25)' : 'rgba(14, 79, 59, 0.18)',
      gap: 6,
    },
    autoDailyModalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,

      minWidth: 0,
      maxWidth: '100%'
    },
    autoDailyModalTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: '#10B981',
      letterSpacing: 0.7,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    autoDailyModalSub: {
      fontSize: 12.5,
      color: colors.textSecondary,
      lineHeight: 17,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dailyMinMaxRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,
    },
    minMaxItem: {
      flex: 1,
      minWidth: 90,
      backgroundColor: colors.surface,
      borderRadius: borderRadius.sm,
      padding: 6,
      borderWidth: 1,
      borderColor: colors.border,
    },
    minMaxLabel: {
      fontSize: 9.5,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    minMaxVal: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.text,
      marginTop: 1,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetAssignmentCard: {
      backgroundColor: colors.surface,
      borderRadius: borderRadius.lg,
      borderWidth: 1.5,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 16,
      gap: 12,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.04)',
        },
      }),
    },
    sensorSetCardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',

      gap: 8, flexWrap: 'wrap'
    ,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      flex: 1, minWidth: 0
    ,
      maxWidth: '100%'
    },
    sensorSetCardTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 0.8,

      flexShrink: 1
    ,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.primary + '18',
    },
    sensorSetBadgeText: {
      fontSize: 11,
      fontWeight: '800',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetDetailsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      paddingVertical: 4,
    },
    sensorSetDetailCol: {
      flex: 1,
      minWidth: windowWidth < 380 ? 0 : 140,

      flexBasis: windowWidth < 380 ? '100%' : 140
    },
    sensorSetDetailLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
      marginBottom: 2,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetDetailVal: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetActionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,

      minWidth: 0,
      maxWidth: '100%'
    },
    fetchSensorLogBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary,

      maxWidth: '100%', minWidth: 0
    },
    fetchSensorLogBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: '#FFFFFF',

      flexShrink: 1
    ,
      minWidth: 0,
      maxWidth: '100%'
    },
    reassignSetBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surfaceLight,
      borderWidth: 1,
      borderColor: colors.border,

      minWidth: 0,
      maxWidth: '100%'
    },
    reassignSetBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    exportCsvBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: borderRadius.md,
      backgroundColor: '#10B98118',
      borderWidth: 1,
      borderColor: '#10B98140',

      minWidth: 0,
      maxWidth: '100%'
    },
    exportCsvBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: '#10B981',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    editCropDetailsBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary + '18',
      borderWidth: 1,
      borderColor: colors.primary + '30',

      minWidth: 0,
      maxWidth: '100%'
    },
    editCropDetailsBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    fetchDbBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: borderRadius.md,
      backgroundColor: '#3B82F618',
      borderWidth: 1,
      borderColor: '#3B82F635',

      minWidth: 0,
      maxWidth: '100%'
    },
    fetchDbBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: '#3B82F6',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    deleteEntirePlantBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: borderRadius.md,
      backgroundColor: '#EF444418',
      borderWidth: 1,
      borderColor: '#EF444440',

      minWidth: 0,
      maxWidth: '100%'
    },
    deleteEntirePlantBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: '#EF4444',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    wipeCropHistoryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: borderRadius.md,
      backgroundColor: '#EF444415',
      borderWidth: 1,
      borderColor: '#EF444430',
      marginLeft: 0,

      minWidth: 0,
      maxWidth: '100%'
    },
    wipeCropHistoryBtnText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: '#EF4444',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    fieldLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 5,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    formInput: {
      height: undefined,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surface,
      paddingHorizontal: 12,
      color: colors.text,
      fontSize: 14,

      minWidth: 0, width: '100%', minHeight: 44
    ,
      maxWidth: '100%',
      paddingVertical: 10,
      flexShrink: 1
    },
    formField: { flex: windowWidth < 600 ? undefined : 1, flexGrow: windowWidth < 600 ? 0 : 1, flexShrink: windowWidth < 600 ? 0 : 1, flexBasis: windowWidth < 600 ? 'auto' : 0, minWidth: 0, maxWidth: '100%' ,
      width: windowWidth < 600 ? '100%' : undefined
    },
    formRow: {
      flexDirection: windowWidth < 600 ? 'column' : 'row',
      gap: 12,
    },
    thresholdsSectionCard: {
      backgroundColor: colors.surfaceLight,
      borderRadius: borderRadius.md,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,

      minWidth: 0,
      maxWidth: '100%',
      width: '100%'
    },
    thresholdsSectionTitle: {
      fontSize: 11,
      fontWeight: '800',
      color: colors.textSecondary,
      letterSpacing: 0.6,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    thresholdsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    thresholdCol: {
      flex: 1,
      minWidth: 0,
      gap: 4,

      flexBasis: windowWidth < 380 ? '100%' : 120
    ,
      maxWidth: '100%'
    },
    thresholdInputLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    thresholdMinMaxRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,

      minWidth: 0,
      maxWidth: '100%',
      width: '100%'
    },
    thresholdInput: {
      height: undefined,
      flex: 1,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surface,
      textAlign: 'center',
      fontSize: 12,
      color: colors.text,

      minWidth: 0, minHeight: 44
    ,
      maxWidth: '100%',
      flexBasis: 0,
      paddingVertical: 8,
      paddingHorizontal: 4,
      flexShrink: 1
    },
    actionBtnDisabled: {
      opacity: 0.6,
    },
    environmentalTrendsCard: {
      backgroundColor: colors.surface,
      borderRadius: borderRadius.lg,
      borderWidth: 1.5,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 16,
      gap: 12,
    },
    trendsHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    trendsHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      minWidth: 0,
      maxWidth: '100%',
      flex: 1
    },
    trendsTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: 0.8,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    trendsSubtitle: {
      fontSize: 12,
      color: colors.textMuted,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    trendsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    trendTile: {
      flex: 1,
      minWidth: windowWidth < 380 ? 0 : 130,
      backgroundColor: colors.surfaceLight,
      borderRadius: borderRadius.md,
      padding: 10,
      borderWidth: 1,
      borderColor: colors.border,

      flexBasis: windowWidth < 380 ? '100%' : 130
    },
    trendTileTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 8,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap'
    },
    trendTileLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    trendTileAvg: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.text,
      marginLeft: 'auto',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    barsContainer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      height: 48,
      paddingTop: 6,
    },
    barCol: {
      alignItems: 'center',
      gap: 3,
      flex: 1,
    },
    barFill: {
      width: 8,
      borderRadius: 4,
    },
    barDayText: {
      fontSize: 9,
      color: colors.textMuted,
      fontWeight: '600',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dashboardStatsOverview: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginBottom: 16,
    },
    dashStatCard: {
      flex: 1,
      minWidth: windowWidth < 380 ? 0 : 140,
      backgroundColor: colors.surface,
      borderRadius: borderRadius.md,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 4,

      flexBasis: windowWidth < 380 ? '100%' : 140
    },
    dashStatLabel: {
      fontSize: 10.5,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.7,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dashStatVal: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    dashStatSub: {
      fontSize: 11,
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sourcePillWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap'
    },
    sourceDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    sourceDotLive: {
      backgroundColor: '#10B981',
    },
    sourceDotSim: {
      backgroundColor: '#F59E0B',
    },
    bulkActionRow: {
      marginBottom: 16,
    },
    bulkFetchBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 12,
      paddingHorizontal: 20,
      borderRadius: borderRadius.md,
      backgroundColor: colors.primary,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 14px rgba(16, 185, 129, 0.25)',
        },
      }),

      minWidth: 0,
      maxWidth: '100%'
    },
    bulkFetchBtnText: {
      fontSize: 14,
      fontWeight: '800',
      color: '#FFFFFF',
      letterSpacing: 0.3,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    immutabilityNotice: {
      flexDirection: 'row',
      gap: 10,
      backgroundColor: colors.primary + '12',
      borderWidth: 1,
      borderColor: colors.primary + '30',
      padding: 12,
      borderRadius: borderRadius.md,
      marginBottom: 12,

      minWidth: 0,
      maxWidth: '100%'
    },
    immutabilityNoticeTextWrap: {
      flex: 1,
      gap: 2,
    },
    immutabilityNoticeTitle: {
      fontSize: 12.5,
      fontWeight: '800',
      color: colors.primary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    immutabilityNoticeDesc: {
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 16,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    reassignListLabel: {
      fontSize: 11,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.8,
      marginBottom: 8,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorSetOptionCard: {
      backgroundColor: colors.surfaceLight,
      borderRadius: borderRadius.md,
      borderWidth: 1.5,
      borderColor: colors.border,
      padding: 12,
      marginBottom: 10,
      gap: 6,
    },
    sensorSetOptionCardActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primary + '0A',
    },
    sensorSetOptionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap',
      gap: 8
    },
    sensorSetOptionTitleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,

      minWidth: 0,
      maxWidth: '100%',
      flex: 1
    },
    sensorOptionRadio: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 2,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sensorOptionRadioActive: {
      borderColor: colors.primary,
    },
    sensorOptionRadioInner: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.primary,
    },
    sensorOptionName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorOptionNameActive: {
      color: colors.primary,
    },
    sensorOptionZone: {
      fontSize: 12,
      color: colors.textSecondary,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorOptionBadge: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    sensorOptionBadgeText: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.textMuted,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorOptionSystem: {
      fontSize: 12,
      color: colors.textSecondary,
      marginLeft: 28,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorOptionProbesRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginLeft: 0,
      marginTop: 2,

      minWidth: 0,
      maxWidth: '100%',
      flexWrap: 'wrap',
      gap: 8
    },
    sensorOptionProbesLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    sensorOptionProbesText: {
      fontSize: 11,
      color: colors.textMuted,
      flex: 1,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    csvPreviewDesc: {
      fontSize: 13,
      color: colors.textSecondary,
      lineHeight: 18,
      marginBottom: 10,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
    csvCodeBox: {
      maxHeight: 260,
      backgroundColor: colors.surfaceLight,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
    },
    csvCodeText: {
      fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
      fontSize: 11,
      color: colors.text,
      lineHeight: 16,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
  });
