import React, { useEffect, useState } from 'react';
import { Image, Platform, type ImageProps } from 'react-native';
import { resolveLogPhoto } from '../services/plantLogPhotos';
import { LOG_PHOTO_PREFIX } from '../utils/logPhotoData';

const FALLBACK_IMAGE = require('../../assets/images/slide1.jpg');

/** Catalog images can fall back to a greenhouse image; evidence photos stay blank. */
export default function SafeImage({ source, onError, useFallback = true, ...props }: ImageProps & { useFallback?: boolean }) {
  const uri = source && typeof source === 'object' && !Array.isArray(source) && 'uri' in source
    ? source.uri || null
    : null;
  const [savedSource, setSavedSource] = useState<{ uri: string; value: string } | null>(null);
  const [failedUri, setFailedUri] = useState<string | null>(null);

  useEffect(() => {
    setFailedUri(null);
    setSavedSource(null);
    let active = true;
    if (uri?.startsWith(LOG_PHOTO_PREFIX)) {
      void resolveLogPhoto(uri).then((value) => { if (active) setSavedSource({ uri, value }); }).catch(() => { if (active) setFailedUri(uri); });
    }
    return () => { active = false; };
  }, [uri]);

  const blockedLocalUri = Platform.OS === 'web' && Boolean(uri && /^(?:file|content|ph|assets-library):/i.test(uri));
  const unavailable = blockedLocalUri || Boolean(uri && failedUri === uri);
  const displayedSource = unavailable ? (useFallback ? FALLBACK_IMAGE : undefined)
    : uri?.startsWith(LOG_PHOTO_PREFIX) ? (savedSource?.uri === uri ? { uri: savedSource.value } : undefined)
    : source;

  return (
    <Image
      {...props}
      source={displayedSource}
      onError={(event) => {
        if (uri) setFailedUri(uri);
        onError?.(event);
      }}
    />
  );
}
