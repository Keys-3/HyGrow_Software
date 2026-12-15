import { useState } from 'react';
import { useIsFocused } from 'expo-router';
import { useThemeColors } from '../../theme/theme';
import SeedlingVector, { type ArtVariant } from './SeedlingVector';
import SeedlingCanvas from './SeedlingCanvas.web';

export default function SeedlingArt({ variant = 'seedling' }: { variant?: ArtVariant }) {
  const [ready, setReady] = useState(false);
  const focused = useIsFocused();
  const { isDarkMode } = useThemeColors();
  return <div aria-hidden style={{position:'relative',width:'100%',height:'100%',pointerEvents:'none'}}>
    {!ready && <SeedlingVector variant={variant}/>}
    <SeedlingCanvas variant={variant} focused={focused} isDarkMode={isDarkMode} onStatus={setReady}/>
  </div>;
}
