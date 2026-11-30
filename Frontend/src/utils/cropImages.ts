import type { ImageSourcePropType } from 'react-native';
import { cropPresetOptions, getCropPresetKey } from './plantThresholds';

export const CROP_OPTIONS = cropPresetOptions;

const images: Record<NonNullable<ReturnType<typeof getCropPresetKey>>, ImageSourcePropType> = {
  fenugreek: require('../../assets/crops/fenugreek.jpg'),
  lettuce: require('../../assets/crops/lettuce.jpg'),
  basil: require('../../assets/crops/basil.jpg'),
  spinach: require('../../assets/crops/spinach.jpg'),
  tomato: require('../../assets/crops/tomato.jpg'),
  pepper: require('../../assets/crops/pepper.jpg'),
  strawberry: require('../../assets/crops/strawberry.jpg'),
};

export function getCropImage(name: string): ImageSourcePropType | undefined {
  const key = getCropPresetKey(name);
  return key ? images[key] : undefined;
}
