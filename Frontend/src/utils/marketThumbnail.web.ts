import type { ImageSourcePropType } from 'react-native';
import { getCropPresetKey } from './plantThresholds';
import { getProduceImageSource, getPublicProducePhotoUrl } from './produceImages';

// 400px WebP versions of assets/crops for listing tiles. Galleries use the originals.
const thumbnails: Record<NonNullable<ReturnType<typeof getCropPresetKey>>, ImageSourcePropType> = {
  fenugreek: require('../../assets/crops/catalog/fenugreek.webp'),
  lettuce: require('../../assets/crops/catalog/lettuce.webp'),
  basil: require('../../assets/crops/catalog/basil.webp'),
  spinach: require('../../assets/crops/catalog/spinach.webp'),
  tomato: require('../../assets/crops/catalog/tomato.webp'),
  pepper: require('../../assets/crops/catalog/pepper.webp'),
  strawberry: require('../../assets/crops/catalog/strawberry.webp'),
  cucumber: require('../../assets/crops/catalog/cucumber.webp'),
  bokChoy: require('../../assets/crops/catalog/bok-choy.webp'),
  kale: require('../../assets/crops/catalog/kale.webp'),
  arugula: require('../../assets/crops/catalog/arugula.webp'),
  cilantro: require('../../assets/crops/catalog/cilantro.webp'),
};

export function marketThumbnail(name?: string | null, category?: string | null, customUrl?: string | null): ImageSourcePropType {
  const sellerPhoto = getPublicProducePhotoUrl(customUrl);
  if (sellerPhoto) return { uri: sellerPhoto };
  const key = getCropPresetKey(name || '');
  return key ? thumbnails[key] : getProduceImageSource(name, category);
}
