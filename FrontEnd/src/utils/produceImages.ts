import type { ImageSourcePropType } from 'react-native';
import { CROP_OPTIONS, getCropImage } from './cropImages';

export const PRODUCE_PRESETS = CROP_OPTIONS.map(preset => ({
  ...preset,
  category: preset.key === 'strawberry' ? 'Fruits' : preset.key === 'basil' ? 'Herbs' : 'Vegetables',
}));

export function getPublicProducePhotoUrl(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  const authority = /^https?:\/\/([^/?#\\\s]+)(?:[/?#][^\\\s]*)?$/i.exec(url)?.[1];
  if (url.length > 2048 || !authority || authority.includes('@')) return null;
  try {
    return new URL(`https://${authority}`).hostname ? url : null;
  } catch {
    return null;
  }
}

export function getProduceImageSource(name?: string | null, category?: string | null, customUrl?: string | null): ImageSourcePropType {
  const publicUrl = getPublicProducePhotoUrl(customUrl);
  if (publicUrl) return { uri: publicUrl };
  return getCropImage(name || '') ?? { uri: getProduceImageUrl(name, category) };
}

/**
 * Returns a high-res, relevant image for any produce or inventory item.
 * If a custom URL is provided, returns it; otherwise maps by keywords.
 */
export function getProduceImageUrl(
  name?: string | null,
  category?: string | null,
  customUrl?: string | null
): string {
  const publicUrl = getPublicProducePhotoUrl(customUrl);
  if (publicUrl) return publicUrl;

  const query = `${name || ''} ${category || ''}`.toLowerCase();

  if (query.includes('lettuce') || query.includes('salad') || query.includes('romaine')) {
    return 'https://images.unsplash.com/photo-1622206151226-18ca2c9ab4a1?w=600&q=80';
  }
  if (query.includes('tomato')) {
    return 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=600&q=80';
  }
  if (query.includes('strawberr') || query.includes('berry')) {
    return 'https://images.unsplash.com/photo-1464965911861-746a04b4bca6?w=600&q=80';
  }
  if (query.includes('basil')) {
    return 'https://images.unsplash.com/photo-1606103920295-9a091573f160?w=600&q=80';
  }
  if (query.includes('spinach') || query.includes('palak')) {
    return 'https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=600&q=80';
  }
  if (query.includes('cucumber') || query.includes('kheera')) {
    return 'https://images.unsplash.com/photo-1449300079323-02e209d9d3a6?w=600&q=80';
  }
  if (query.includes('microgreen') || query.includes('sprout')) {
    return 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=600&q=80';
  }
  if (query.includes('pepper') || query.includes('capsicum') || query.includes('chilli')) {
    return 'https://images.unsplash.com/photo-1563565375-f3fdfdbefa83?w=600&q=80';
  }
  if (query.includes('kale')) {
    return 'https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=600&q=80';
  }
  if (query.includes('mint') || query.includes('pudina')) {
    return 'https://images.unsplash.com/photo-1628556270448-4d4e4148e1b1?w=600&q=80';
  }
  if (query.includes('bok choy') || query.includes('cabbage')) {
    return 'https://images.unsplash.com/photo-1582515073490-39981397c445?w=600&q=80';
  }
  if (query.includes('herb') || query.includes('coriander') || query.includes('parsley')) {
    return 'https://images.unsplash.com/photo-1509358271058-acd22cc93898?w=600&q=80';
  }
  if (query.includes('fruit')) {
    return 'https://images.unsplash.com/photo-1619566636858-adf3ef46400b?w=600&q=80';
  }

  // General fresh organic hydroponic produce fallback
  return 'https://images.unsplash.com/photo-1622206151226-18ca2c9ab4a1?w=600&q=80';
}

