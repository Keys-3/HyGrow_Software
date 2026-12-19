import { useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useAccountWorkspace } from '../AccountWorkspace';
import { requestCoolifyMarketplace } from '../../services/coolifyMarketplace';
import { getProduceImageSource } from '../../utils/produceImages';
import { useThemeColors } from '../../theme/theme';
import SafeImage from '../SafeImage';
import { ImageOff } from 'lucide-react-native';

// Draft and sold-out photos cannot be fetched from the public catalog.
export function InventoryPhoto({ item, previewUri, style }) {
  const colors = useThemeColors();
  const workspace = useAccountWorkspace();
  const accountId = workspace?.account.id;
  const privatePhoto = !previewUri && item.has_photo && (!item.is_listed || item.quantity <= 0);
  const [photo, setPhoto] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [privatePhoto, item.image_url, previewUri, item.name, item.category]);
  useEffect(() => {
    setPhoto(null);
    if (!privatePhoto) return;
    const controller = new AbortController();
    requestCoolifyMarketplace('/inventory/' + encodeURIComponent(item.id) + '/photo', {
      authenticated: true, accountId, signal: controller.signal,
    }).then(data => {
      if (!controller.signal.aborted) setPhoto({ url: item.image_url, uri: 'data:image/webp;base64,' + data.imageBase64 });
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [privatePhoto, accountId, item.id, item.image_url]);

  if (failed || (privatePhoto && photo?.url !== item.image_url)) {
    return <View style={[style, { alignItems: 'center', justifyContent: 'center' }]}>
      {failed ? <ImageOff accessibilityLabel="Photo unavailable" size={22} color={colors.textMuted} /> :
        <ActivityIndicator color={colors.accent} />}
    </View>;
  }
  const uri = privatePhoto ? photo?.uri : previewUri;
  return <SafeImage style={style} resizeMode="cover" useFallback={false}
    source={uri ? { uri } : getProduceImageSource(item.name, item.category, item.image_url)}
    onError={() => setFailed(true)} />;
}
