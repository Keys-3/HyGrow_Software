'use dom';

import type { DOMProps } from 'expo/dom';
import SeedlingCanvas from './SeedlingCanvas.web';
import type { ArtVariant } from './SeedlingVector';

type Props = {
  variant: ArtVariant;
  isDarkMode: boolean;
  reduceMotion: boolean;
  onStatus: (variant: ArtVariant, ready: boolean) => Promise<void>;
  dom?: DOMProps;
};

// This local document only receives presentation state. Account fields stay in native views.
export default function AuthArtDOM({ variant, isDarkMode, reduceMotion, onStatus }: Props) {
  return <div aria-hidden style={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
    <SeedlingCanvas variant={variant} isDarkMode={isDarkMode} reduceMotion={reduceMotion}
      embedded focused onStatus={ready => { void onStatus(variant, ready); }} />
  </div>;
}
