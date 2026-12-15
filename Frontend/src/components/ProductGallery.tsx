import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Modal, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../theme/theme';
import { getCropImage } from '../utils/cropImages';
import { getCropPresetKey } from '../utils/plantThresholds';
import { getProduceImageSource, getProduceImageUrl, getPublicProducePhotoUrl } from '../utils/produceImages';
import type { Product } from '../utils/marketShop';
import SafeImage from './SafeImage';
import { PressableScale } from './PressableScale';

// Only rotate through distinct photos. Generic crop references are separate from a seller's own photo.
function galleryFor(item: Product) {
  const own = getPublicProducePhotoUrl(item.image_url);
  const crop = getCropImage(item.title);
  const sources = [{ source:getProduceImageSource(item.title, item.category, own), label:own ? 'Grower photo' : 'Crop reference' }];
  if (own && crop) sources.push({ source:crop, label:'Crop reference' });
  const key = getCropPresetKey(item.title);
  if (key && ['lettuce','tomato','strawberry','spinach','pepper','cucumber'].includes(key)) {
    const uri = getProduceImageUrl(key);
    if (uri !== own) sources.push({ source:{ uri }, label:'Produce reference' });
  }
  return sources;
}

export default function ProductGallery({ product, paused }: { product:Product; paused:boolean }) {
  const c = useThemeColors();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const [current,setCurrent] = useState(0);
  const [failed,setFailed] = useState<number[]>([]);
  const [playing,setPlaying] = useState(!reduced);
  const [foreground,setForeground] = useState(AppState.currentState === 'active');
  const [zoom,setZoom] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;
  const images = useMemo(() => galleryFor(product).map((photo,id) => ({ ...photo,id }))
    .filter(photo => !failed.includes(photo.id)), [product, failed]);
  const n = images.length;
  const index = current % Math.max(1, n);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => setForeground(next === 'active'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!focused || !foreground || !playing || paused || zoom || n < 2) return;
    const timer = setInterval(() => setCurrent(i => (i + 1) % n), 6500);
    return () => clearInterval(timer);
  }, [n, focused, foreground, playing, paused, zoom]);
  useEffect(() => {
    if (reduced) return;
    fade.setValue(0.65);
    const motion = Animated.timing(fade, { toValue:1, duration:230, useNativeDriver:true });
    motion.start();
    return () => motion.stop();
  }, [index, fade, reduced]);
  const choose = (i:number) => { setPlaying(false); setCurrent((i + n) % n); };
  const control = (label:string, Icon:typeof X, press:() => void) =>
    <PressableScale accessibilityRole="button" accessibilityLabel={label} onPress={press}
      style={[styles.icon,{ backgroundColor:c.surface }]}><Icon size={18} color={c.text} /></PressableScale>;
  const controls = n > 1 && <>
    {control('Previous photo', ChevronLeft, () => choose(index - 1))}
    {control('Next photo', ChevronRight, () => choose(index + 1))}
  </>;
  const photo = images[index];
  return <View style={{ gap:8 }}>
    <View style={[styles.frame,{ backgroundColor:c.surfaceLight }]}>
      <Animated.View style={[StyleSheet.absoluteFill,{ opacity:fade }]}>
        <SafeImage source={photo.source} style={styles.image} resizeMode="cover"
          accessibilityLabel={product.title + ' · ' + photo.label + ' ' + (index + 1) + ' of ' + n}
          onError={() => { if (photo.id) setFailed(prev => [...prev,photo.id]); }} />
      </Animated.View>
      <View style={styles.actions}>
        {n > 1 && control(playing ? 'Pause photos' : 'Play photos', playing ? Pause : Play, () => setPlaying(!playing))}
        {control('Enlarge photo', Maximize2, () => { setPlaying(false); setZoom(true); })}
      </View>
    </View>
    <View style={styles.row}>
      {n > 1 && images.map((item,i) => <PressableScale key={item.id} onPress={() => choose(i)}
        accessibilityRole="button" accessibilityState={{ selected:index === i }} accessibilityLabel={'Show photo ' + (i + 1)}
        style={[styles.thumb,{ borderColor:index === i ? c.accent : c.border }]}>
        <SafeImage source={item.source} style={styles.mini} onError={() => { if (item.id) setFailed(prev => [...prev,item.id]); }} />
      </PressableScale>)}
      <Text style={{ flex:1, color:c.textSecondary, fontSize:12 }}>{photo.label}</Text>
      {controls}
    </View>
    <Modal visible={zoom} animationType={reduced ? 'none' : 'fade'} onRequestClose={() => setZoom(false)}>
      <View style={{ flex:1, padding:20, paddingTop:insets.top + 16, paddingBottom:insets.bottom + 16, backgroundColor:c.background }}>
        <View style={styles.row}><Text style={{ color:c.text, flex:1, fontSize:18, fontWeight:'700' }}>{product.title}</Text>
          {control('Close photo', X, () => setZoom(false))}</View>
        <SafeImage source={photo.source} style={{ flex:1, width:'100%' }} resizeMode="contain" accessibilityLabel={product.title} />
        <View style={styles.row}><Text style={{ color:c.textSecondary, flex:1 }}>{photo.label} · {index + 1} / {n}</Text>{controls}</View>
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  frame:{ width:'100%', aspectRatio:1.6, borderRadius:18, overflow:'hidden' },
  image:{ width:'100%', height:'100%' },
  actions:{ position:'absolute', top:10, right:10, flexDirection:'row', gap:8 },
  row:{ flexDirection:'row', alignItems:'center', gap:6, flexWrap:'wrap' },
  icon:{ width:44, height:44, borderRadius:22, alignItems:'center', justifyContent:'center' },
  thumb:{ width:48, height:46, padding:2, borderRadius:11, borderWidth:2 },
  mini:{ width:'100%', height:'100%', borderRadius:7 },
});
