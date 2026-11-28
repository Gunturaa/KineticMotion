export type StylePresetId =
  | 'collage-whip'
  | 'camera-stack'
  | 'threshold-glitch'
  | 'swiss-kinetic'
  | 'polaroid-cinema'
  | 'pop-starburst'
  | 'chat-os-pop'
  | 'code-rain'
  | 'macos-vscode'
  | 'macos-terminal'
  | 'macos-spotlight'
  | 'macos-finder'
  | 'git-diff'
  | 'nvim-crt'
  | 'json-api'
  | 'build-log'
  | 'notebook-cell'
  | 'spotify-lyrics'
  | 'echo-stack'
  | 'neon-outline'
  | 'shutter-bands'
  | 'corner-frames'
  | 'one-bit-dither'
  | 'aurora-gradient'
  | 'codin-red-macro'
  | 'malfurra-autocomplete'
  | 'codin-sketch-code';

export type TemplateCategory = 'coding' | 'kinetic';

export type AspectRatioId = '9:16' | '16:9' | '1:1';

export type LyricFontId =
  | 'Archivo Black'
  | 'Syne'
  | 'Bebas Neue'
  | 'Instrument Serif'
  | 'JetBrains Mono';

export type PaletteId = 'stark-contrast' | 'crimson-tape' | 'cobalt-print' | 'acid-paper' | 'pop-amber';

export type LayerType = 'background' | 'image' | 'video' | 'visualizer' | 'lyrics' | 'hud';

export type ImageZoomMode = 'beat-pump' | 'zoom-in' | 'zoom-out' | 'static';

export type MediaCropRatio = 'original' | '1:1' | '4:5' | '16:9' | '9:16' | 'circle';

export type VisualizerStyle = 'bars' | 'wave' | 'ring';

export type BeatMode = 'audio' | 'bpm' | 'none';

export type CameraFollowMode = 'line' | 'word';

export type TypingAnimationMode = 'flow' | 'word';

export type ExportResolution = '720p' | '1080p';
export type ExportFps = 30 | 60;
export type ExportFormat = 'auto' | 'mp4' | 'mov' | 'mov-alpha' | 'webm';

export interface PostFxSettings {
  grain: number; // 0..1
  rgbSplit: number; // 0..1
  bloom: number; // 0..1
  scanlines: number; // 0..1
  vignette: number; // 0..1
}

export interface ExportConfig {
  resolution: ExportResolution;
  fps: ExportFps;
  format: ExportFormat;
}

export interface LayerItem {
  id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  opacity: number; // 0..1
  x: number; // -0.5 .. 0.5 normalized to canvas width
  y: number; // -0.5 .. 0.5 normalized to canvas height
  scale: number; // 0.2 .. 2.5
  rotation: number; // degrees -180 .. 180
  beatReact: boolean;
  zoomMode?: ImageZoomMode;
  polaroidFrame?: boolean;
  // Crop, inner zoom & timing options (Image, GIF, Video, Visualizer)
  cropRatio?: MediaCropRatio;
  cropZoom?: number; // 1.0 .. 3.0 inner zoom inside crop frame
  cropX?: number; // -1 .. 1 horizontal pan inside crop
  cropY?: number; // -1 .. 1 vertical pan inside crop
  startTime?: number; // optional timeline start in seconds
  endTime?: number; // optional timeline end in seconds
  playbackSpeed?: number; // 0.25 .. 2.5 speed multiplier for GIF & Video
  // Video layer options
  videoBlur?: number; // 0..16 px
  videoDim?: number; // 0..0.85 dark overlay
  // Visualizer options
  visualizerStyle?: VisualizerStyle;
  // Shared media asset source
  bgMediaType?: 'image' | 'video'; // when type === 'background' has custom media
  assetSrc?: string; // data URL or object URL
  assetName?: string;
  seed?: number;
}

export interface MotionTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  tag: string;
  description: string;
  aspectRatio: AspectRatioId;
  preset: StylePresetId;
  font: LyricFontId;
  palette: PaletteId;
  bpm: number;
  fontSizeScale: number;
  motionIntensity: number;
  audioReactivity: number;
  beatZoomStrength: number;
  motionBlur: boolean;
  longShadow: boolean;
  layers: LayerItem[];
}

export interface LyricWordTiming {
  text: string;
  start: number; // absolute start time in seconds
  end: number; // absolute end time in seconds
}

export interface LyricLine {
  id: string;
  time: number; // start time in seconds
  endTime?: number; // optional explicit end time (e.g. from blank LRC timestamp)
  text: string;
  words?: LyricWordTiming[]; // optional per-word vocal timestamps (from AI Transcribe)
  presetOverride?: StylePresetId;
}

export interface AudioMetrics {
  bass: number; // 0..1
  mid: number; // 0..1
  energy: number; // 0..1
  beatHit: number; // 0..1 sharp decaying punch on each beat
  beatPhase: number; // 0..1 progress inside current beat
  beatCount: number; // integer beat index
  beatSigned: number; // +1 on even beats (zoom-in), -1 on odd beats (zoom-out)
  spectrum: number[]; // 32 normalized bins 0..1
  waveform: number[]; // 64 normalized samples -1..1
}

export interface ProjectSettings {
  title: string;
  artist: string;
  templateId: string;
  preset: StylePresetId;
  aspectRatio: AspectRatioId;
  font: LyricFontId;
  palette: PaletteId;
  beatMode: BeatMode;
  cameraMode: CameraFollowMode;
  typingMode: TypingAnimationMode;
  bpm: number; // 60 .. 190
  fontSizeScale: number; // 0.7 .. 1.4
  motionIntensity: number; // 0 .. 1.5
  audioReactivity: number; // 0 .. 1.5
  beatZoomStrength: number; // 0 .. 2.0
  motionBlur: boolean;
  longShadow: boolean;
  fx: PostFxSettings;
  exportConfig: ExportConfig;
}

export interface SavedProjectPayload {
  version: number;
  savedAt: string;
  settings: ProjectSettings;
  lyrics: LyricLine[];
  layers: LayerItem[];
}

export interface PaletteConfig {
  id: PaletteId;
  name: string;
  bgDark: string;
  bgLight: string;
  textOnDark: string;
  textOnLight: string;
  accent: string;
}

export const DEFAULT_POST_FX: PostFxSettings = {
  grain: 0.14,
  rgbSplit: 0.18,
  bloom: 0.12,
  scanlines: 0,
  vignette: 0.25,
};

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  resolution: '1080p',
  fps: 60,
  format: 'mp4',
};

export const PALETTES: Record<PaletteId, PaletteConfig> = {
  'stark-contrast': {
    id: 'stark-contrast',
    name: 'Stark B&W',
    bgDark: '#09090B',
    bgLight: '#F4F4F0',
    textOnDark: '#FAFAFA',
    textOnLight: '#09090B',
    accent: '#FF3B1D',
  },
  'pop-amber': {
    id: 'pop-amber',
    name: 'Pop Amber',
    bgDark: '#1A1C20',
    bgLight: '#F6EBA8',
    textOnDark: '#FAFAFA',
    textOnLight: '#141619',
    accent: '#F59E0B',
  },
  'crimson-tape': {
    id: 'crimson-tape',
    name: 'Crimson Tape',
    bgDark: '#0D0809',
    bgLight: '#F5EFEA',
    textOnDark: '#FAF5F0',
    textOnLight: '#12090A',
    accent: '#E11D48',
  },
  'cobalt-print': {
    id: 'cobalt-print',
    name: 'Cobalt Print',
    bgDark: '#080B12',
    bgLight: '#EEF2F8',
    textOnDark: '#F8FAFC',
    textOnLight: '#0B132B',
    accent: '#2563EB',
  },
  'acid-paper': {
    id: 'acid-paper',
    name: 'Acid Paper',
    bgDark: '#0A0B08',
    bgLight: '#F2F4EC',
    textOnDark: '#F4F6EE',
    textOnLight: '#0D0F0A',
    accent: '#B4F000',
  },
};

export const ASPECT_DIMENSIONS: Record<AspectRatioId, { width: number; height: number; label: string }> = {
  '9:16': { width: 1080, height: 1920, label: '9:16 Reels' },
  '16:9': { width: 1920, height: 1080, label: '16:9 Wide' },
  '1:1': { width: 1080, height: 1080, label: '1:1 Square' },
};

export function getExportDimensions(aspectRatio: AspectRatioId, resolution: ExportResolution): { width: number; height: number } {
  const base = ASPECT_DIMENSIONS[aspectRatio];
  if (resolution === '1080p') return { width: base.width, height: base.height };
  // 720p scale (2/3 of 1080p, even integers for video encoders)
  return {
    width: Math.round((base.width * 2) / 6) * 2,
    height: Math.round((base.height * 2) / 6) * 2,
  };
}

export const SAMPLE_LYRICS: LyricLine[] = [
  { id: 'l-1', time: 0.4, text: 'I HIT IT *FAST*' },
  { id: 'l-2', time: 2.0, text: 'I HIT IT *SLOW*' },
  { id: 'l-3', time: 3.6, text: 'BY THE MORNING GIRL I *GOTTA GO*' },
  { id: 'l-4', time: 5.5, text: 'GOTTA GET READY TONIGHT IS MY *SHOW*' },
  { id: 'l-5', time: 7.5, text: 'IF YOU OKAY YOU MIGHT HELP ME MY SHOW' },
  { id: 'l-6', time: 9.6, text: 'GOT BIG *POINTS* RIGHT UNDER MY NOSE' },
  { id: 'l-7', time: 11.6, text: 'THESE GUYS MAD CAUSE I GOT ALL THE *DOUGH*' },
];
