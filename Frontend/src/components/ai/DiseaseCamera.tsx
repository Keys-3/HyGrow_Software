export type DiseaseCameraAsset = {
  uri: string;
  base64: string;
  fileName: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
};

export type DiseaseCameraProps = {
  visible: boolean;
  onCapture: (asset: DiseaseCameraAsset) => void;
  captureRef: RefObject<(() => void) | null>;
  flash?: 'auto' | 'on' | 'off';
  fillPreview?: boolean;
  onStatusChange?: (status: DiseaseCameraStatus) => void;
};

export type DiseaseCameraStatus = 'loading' | 'ready' | 'paused' | 'error';

export default function DiseaseCamera(_props: DiseaseCameraProps) {
  return null;
}
import type { RefObject } from 'react';
