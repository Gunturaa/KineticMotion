import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { BrandLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { SaasTheme } from './components/saas/SaasNavbar';
import type { SaasRoute } from './components/saas/TemplatePreviewCanvas';
import type { ClipMode } from './components/StageCanvas';
import { AudioEngine, decodeAudioWaveform, generateDemoBeatWavFile } from './engine/audio';
import { decodeAnimatedGif, DecodedGif, isGifAsset } from './engine/gifDecoder';
import { renderFrame } from './engine/renderer';

const CloudModal = lazy(() =>
  import('./components/CloudModal').then((m) => ({ default: m.CloudModal }))
);
const InspectorPanel = lazy(() =>
  import('./components/InspectorPanel').then((m) => ({ default: m.InspectorPanel }))
);
const LyricEditor = lazy(() =>
  import('./components/LyricEditor').then((m) => ({ default: m.LyricEditor }))
);
const StageCanvas = lazy(() =>
  import('./components/StageCanvas').then((m) => ({ default: m.StageCanvas }))
);
const LandingPage = lazy(() =>
  import('./components/saas/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const TemplatesPage = lazy(() =>
  import('./components/saas/TemplatesPage').then((m) => ({ default: m.TemplatesPage }))
);
const DashboardPage = lazy(() =>
  import('./components/saas/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const DocsPage = lazy(() =>
  import('./components/saas/DocsPage').then((m) => ({ default: m.DocsPage }))
);
const AdminPage = lazy(() =>
  import('./components/saas/AdminPage').then((m) => ({ default: m.AdminPage }))
);
const LegalPage = lazy(() =>
  import('./components/saas/LegalPage').then((m) => ({ default: m.LegalPage }))
);
const ServerRenderPage = lazy(() =>
  import('./components/render/ServerRenderPage').then((m) => ({ default: m.ServerRenderPage }))
);
import { checkIsCurrentUserAdmin, trackEvent } from './lib/analytics';
import {
  detectServerRenderCapabilities,
  runInstaBoxServerRender,
  ServerRenderCapabilities,
} from './lib/serverRender';
import {
  guessTrackFromFilename,
  LrclibResult,
  searchLrclib,
} from './lib/autoLyrics';
import {
  AppLang,
  persistLang,
  readInitialLang,
  ROUTE_TITLES_I18N,
  STUDIO_COPY,
  UI_COPY,
} from './lib/i18n';
import {
  CloudProjectRecord,
  loadCloudProject,
  saveCloudProject,
} from './lib/cloudProjects';
import { supabase } from './lib/supabase';
import { cloneTemplateLayers, MOTION_TEMPLATES } from './templates';
import {
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_POST_FX,
  getExportDimensions,
  LayerItem,
  LyricLine,
  MotionTemplate,
  PostFxSettings,
  ProjectSettings,
  SAMPLE_LYRICS,
} from './types';
import {
  downloadProjectJson,
  loadProjectFromLocalStorage,
  parseProjectFile,
  saveProjectToLocalStorage,
} from './utils/projectStorage';

type MobileTab = 'stage' | 'lyrics' | 'style';

const INITIAL_TEMPLATE = MOTION_TEMPLATES[0];

const DEFAULT_SETTINGS: ProjectSettings = {
  title: 'NIGHT SHIFT',
  artist: 'KINETIC LAB',
  templateId: INITIAL_TEMPLATE.id,
  preset: INITIAL_TEMPLATE.preset,
  aspectRatio: INITIAL_TEMPLATE.aspectRatio,
  font: INITIAL_TEMPLATE.font,
  palette: INITIAL_TEMPLATE.palette,
  beatMode: 'audio',
  cameraMode: 'line',
  typingMode: 'flow',
  bpm: INITIAL_TEMPLATE.bpm,
  fontSizeScale: INITIAL_TEMPLATE.fontSizeScale,
  motionIntensity: INITIAL_TEMPLATE.motionIntensity,
  audioReactivity: INITIAL_TEMPLATE.audioReactivity,
  beatZoomStrength: INITIAL_TEMPLATE.beatZoomStrength,
  motionBlur: INITIAL_TEMPLATE.motionBlur,
  longShadow: INITIAL_TEMPLATE.longShadow,
  fx: { ...DEFAULT_POST_FX },
  exportConfig: { ...DEFAULT_EXPORT_CONFIG },
};

function isAppleSafariBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /^((?!chrome|crios|android|fxios).)*safari/i.test(ua);
  return isIos || isSafari;
}

function pickBestRecordingMime(
  preferAlpha: boolean,
  preferWebm: boolean
): { mimeType?: string; ext: 'mp4' | 'webm' } {
  const webmList = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const mp4List = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a',
    'video/mp4',
  ];

  // Try preferred container first, then cross-fallback (critical for iOS Safari which ONLY supports video/mp4)
  const ordered = preferAlpha || preferWebm ? [...webmList, ...mp4List] : [...mp4List, ...webmList];
  for (const m of ordered) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, ext: m.startsWith('video/mp4') ? 'mp4' : 'webm' };
    }
  }
  // Never force an unsupported mimeType: let the browser pick its native default
  return { mimeType: undefined, ext: 'mp4' };
}

function resolveRouteFromPathname(pathname: string): SaasRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/templates') return '/templates';
  if (clean === '/docs') return '/docs';
  if (clean === '/dashboard') return '/dashboard';
  if (clean === '/admin') return '/admin';
  if (clean === '/editor') return '/editor';
  if (clean === '/privacy') return '/privacy';
  if (clean === '/terms') return '/terms';
  return '/';
}

const THEME_STORAGE_KEY = 'kinetic_saas_theme_v2';

function readInitialTheme(): SaasTheme {
  if (typeof window === 'undefined') return 'dark';
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'dark' || stored === 'light') return stored;
  return 'dark';
}

export const App: React.FC = () => {
  if (typeof window !== 'undefined' && window.location.pathname === '/__render') {
    return (
      <ErrorBoundary>
        <Suspense fallback={null}>
          <ServerRenderPage />
        </Suspense>
      </ErrorBoundary>
    );
  }
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
};

const StudioApp: React.FC = () => {
  const savedBoot = useMemo(() => loadProjectFromLocalStorage(), []);
  const [route, setRoute] = useState<SaasRoute>(() =>
    typeof window !== 'undefined' ? resolveRouteFromPathname(window.location.pathname) : '/'
  );
  const [saasTheme, setSaasTheme] = useState<SaasTheme>(readInitialTheme);
  const [lang, setLang] = useState<AppLang>(readInitialLang);

  const handleToggleSaasTheme = useCallback(() => {
    setSaasTheme((prev) => {
      const next: SaasTheme = prev === 'light' ? 'dark' : 'light';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      }
      return next;
    });
  }, []);

  const handleToggleLang = useCallback(() => {
    setLang((prev) => {
      const next: AppLang = prev === 'id' ? 'en' : 'id';
      persistLang(next);
      return next;
    });
  }, []);

  const [lyrics, setLyrics] = useState<LyricLine[]>(() => savedBoot?.lyrics ?? SAMPLE_LYRICS);
  const [settings, setSettings] = useState<ProjectSettings>(
    () => savedBoot?.settings ?? DEFAULT_SETTINGS
  );
  const [layers, setLayers] = useState<LayerItem[]>(() =>
    (savedBoot?.layers ?? cloneTemplateLayers(INITIAL_TEMPLATE.layers)).filter((l) => l.type !== 'hud')
  );
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    () => (savedBoot?.layers ?? INITIAL_TEMPLATE.layers).find((l) => l.type === 'image')?.id ?? null
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0.45);
  const [clipMode, setClipMode] = useState<ClipMode>('lyrics');
  const [customRange, setCustomRange] = useState<{ start: number; end: number } | null>(null);
  const [trimOpen, setTrimOpen] = useState(false);
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioFileState, setAudioFileState] = useState<File | null>(null);
  const [autoLyricSuggestion, setAutoLyricSuggestion] = useState<LrclibResult | null>(null);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [coverName, setCoverName] = useState<string | null>(null);
  const [beatLevel, setBeatLevel] = useState(0);
  const [projectStatus, setProjectStatus] = useState<string | null>(null);

  const [isSyncMode, setIsSyncMode] = useState(false);
  const [syncPointer, setSyncPointer] = useState(0);

  const [isExporting, setIsExporting] = useState(false);
  const [exportStatusText, setExportStatusText] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [exportExt, setExportExt] = useState<string>('mp4');
  const [exportHasAudio, setExportHasAudio] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [hasMp4Server, setHasMp4Server] = useState<boolean>(false);
  const [serverRenderCaps, setServerRenderCaps] = useState<ServerRenderCapabilities>({
    available: false,
    mode: 'none',
    directOrigin: '',
    maxClipDurationSec: 180,
    maxUploadBytes: 150 * 1024 * 1024,
  });
  const cancelServerRenderRef = useRef<(() => Promise<void>) | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>('stage');

  // Supabase Auth & Cloud Project state
  const [user, setUser] = useState<User | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [activeCloudProjectId, setActiveCloudProjectId] = useState<string | null>(null);
  const [cloudAudioPath, setCloudAudioPath] = useState<string | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudBusyMessage, setCloudBusyMessage] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioFileRef = useRef<File | null>(null);
  const mediaFilesByLayerIdRef = useRef<Map<string, File>>(new Map());
  const projectFileRef = useRef<HTMLInputElement>(null);
  const audioEngineRef = useRef<AudioEngine>(new AudioEngine());
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const gifCacheRef = useRef<Map<string, DecodedGif>>(new Map());
  const gifDecodingRef = useRef<Set<string>>(new Set());
  const videoCacheRef = useRef<Map<string, HTMLVideoElement>>(new Map());

  const timeRef = useRef(currentTime);
  const playingRef = useRef(isPlaying);
  const lastFrameRef = useRef<number | null>(null);

  // Undo / Redo history stack (up to 40 snapshots)
  type HistorySnapshot = {
    settings: ProjectSettings;
    lyrics: LyricLine[];
    layers: LayerItem[];
  };
  const historyPastRef = useRef<HistorySnapshot[]>([]);
  const historyFutureRef = useRef<HistorySnapshot[]>([]);
  const lastSnapshotRef = useRef<HistorySnapshot>({
    settings,
    lyrics,
    layers,
  });
  const skipHistoryRef = useRef(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  useEffect(() => {
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false;
      lastSnapshotRef.current = { settings, lyrics, layers };
      return;
    }
    const timer = window.setTimeout(() => {
      const prev = lastSnapshotRef.current;
      if (
        prev.settings === settings &&
        prev.lyrics === lyrics &&
        prev.layers === layers
      ) {
        return;
      }
      historyPastRef.current = [...historyPastRef.current.slice(-39), prev];
      historyFutureRef.current = [];
      lastSnapshotRef.current = { settings, lyrics, layers };
      setCanUndo(historyPastRef.current.length > 0);
      setCanRedo(false);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [layers, lyrics, settings]);

  const handleUndo = useCallback(() => {
    if (historyPastRef.current.length === 0) return;
    const prev = historyPastRef.current[historyPastRef.current.length - 1];
    historyPastRef.current = historyPastRef.current.slice(0, -1);
    historyFutureRef.current = [
      { settings, lyrics, layers },
      ...historyFutureRef.current.slice(0, 39),
    ];
    skipHistoryRef.current = true;
    setSettings(prev.settings);
    setLyrics(prev.lyrics);
    setLayers(prev.layers);
    setCanUndo(historyPastRef.current.length > 0);
    setCanRedo(historyFutureRef.current.length > 0);
  }, [layers, lyrics, settings]);

  const handleRedo = useCallback(() => {
    if (historyFutureRef.current.length === 0) return;
    const [next, ...rest] = historyFutureRef.current;
    historyFutureRef.current = rest;
    historyPastRef.current = [
      ...historyPastRef.current.slice(-39),
      { settings, lyrics, layers },
    ];
    skipHistoryRef.current = true;
    setSettings(next.settings);
    setLyrics(next.lyrics);
    setLayers(next.layers);
    setCanUndo(historyPastRef.current.length > 0);
    setCanRedo(historyFutureRef.current.length > 0);
  }, [layers, lyrics, settings]);

  // Warn before closing tab during active export
  useEffect(() => {
    if (!isExporting) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isExporting]);

  timeRef.current = currentTime;
  playingRef.current = isPlaying;

  const navigate = useCallback((nextRoute: SaasRoute, query = '') => {
    if (nextRoute !== '/editor') {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      playingRef.current = false;
      setIsPlaying(false);
    }
    const targetUrl = query ? `${nextRoute}${query}` : nextRoute;
    if (typeof window !== 'undefined' && `${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    setRoute(nextRoute);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = resolveRouteFromPathname(window.location.pathname);
      if (next !== '/editor') {
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
        playingRef.current = false;
        setIsPlaying(false);
      }
      setRoute(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Keep document.title and <html lang> synced with active route & language, and track page views
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.title = ROUTE_TITLES_I18N[lang][route];
    }
    trackEvent('page_view', route, { lang, theme: saasTheme });
  }, [lang, route, saasTheme]);

  // Verify admin role strictly via Postgres RPC whenever user changes
  useEffect(() => {
    let active = true;
    if (!user) {
      setIsAdminUser(false);
      return;
    }
    void checkIsCurrentUserAdmin().then((ok) => {
      if (active) setIsAdminUser(ok);
    });
    return () => {
      active = false;
    };
  }, [user]);

  // Subscribe to Supabase Auth session state
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => {
      setUser(data.user ?? null);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        setCloudModalOpen(true);
      }
      if (!session?.user) {
        setActiveCloudProjectId(null);
        setCloudAudioPath(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  // Detect whether InstaBox server render or local ffmpeg MP4 server is available
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then(async (res) => {
        if (!res.ok) return;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return;
        const data = (await res.json()) as { ok?: boolean; ffmpeg?: boolean };
        if (!cancelled && data.ok && data.ffmpeg) {
          setHasMp4Server(true);
        }
      })
      .catch(() => {});

    void detectServerRenderCapabilities().then((caps) => {
      if (!cancelled) setServerRenderCaps(caps);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced auto-save to localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveProjectToLocalStorage(settings, lyrics, layers);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [layers, lyrics, settings]);

  // Preload image, animated GIF, video & custom background media sources into caches
  useEffect(() => {
    for (const layer of layers) {
      const isBgImg = layer.type === 'background' && layer.bgMediaType !== 'video';
      const isBgVid = layer.type === 'background' && layer.bgMediaType === 'video';
      if ((layer.type === 'image' || isBgImg) && layer.assetSrc) {
        if (!imageCacheRef.current.has(layer.assetSrc)) {
          const img = new Image();
          img.src = layer.assetSrc;
          imageCacheRef.current.set(layer.assetSrc, img);
        }
        if (
          isGifAsset(layer.assetName || layer.assetSrc) &&
          !gifCacheRef.current.has(layer.assetSrc) &&
          !gifDecodingRef.current.has(layer.assetSrc)
        ) {
          const srcUrl = layer.assetSrc;
          gifDecodingRef.current.add(srcUrl);
          decodeAnimatedGif(srcUrl)
            .then((decoded) => {
              if (decoded) gifCacheRef.current.set(srcUrl, decoded);
            })
            .finally(() => {
              gifDecodingRef.current.delete(srcUrl);
            });
        }
      }
      if ((layer.type === 'video' || isBgVid) && layer.assetSrc && !videoCacheRef.current.has(layer.assetSrc)) {
        const vid = document.createElement('video');
        vid.src = layer.assetSrc;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        if (playingRef.current) vid.play().catch(() => {});
        videoCacheRef.current.set(layer.assetSrc, vid);
      }
    }
  }, [layers]);

  // Keep video background layers playing/paused in sync with main playback
  useEffect(() => {
    videoCacheRef.current.forEach((vid) => {
      if (isPlaying) {
        vid.play().catch(() => {});
      } else {
        vid.pause();
      }
    });
  }, [isPlaying]);

  const lyricBounds = useMemo(() => {
    if (lyrics.length === 0) {
      return { start: 0, end: audioDuration && audioDuration > 0 ? audioDuration : 10 };
    }
    const sorted = [...lyrics].sort((a, b) => a.time - b.time);
    const first = sorted[0].time;
    const last = sorted[sorted.length - 1];
    const start = first > 1.2 ? Math.max(0, Number((first - 0.5).toFixed(2))) : 0;
    const end = Number(
      (last.endTime !== undefined ? last.endTime + 0.5 : last.time + 2.8).toFixed(2)
    );
    return { start, end: Math.max(start + 1.0, end) };
  }, [audioDuration, lyrics]);

  const duration = useMemo(() => {
    if (audioDuration && audioDuration > 0) return Math.max(audioDuration, lyricBounds.end);
    return lyricBounds.end;
  }, [audioDuration, lyricBounds.end]);

  const clipStart = useMemo(() => {
    if (clipMode === 'custom' && customRange) {
      return Number(Math.max(0, Math.min(customRange.start, Math.max(0, duration - 0.5))).toFixed(2));
    }
    if (clipMode === 'lyrics') return lyricBounds.start;
    return 0;
  }, [clipMode, customRange, duration, lyricBounds.start]);

  const clipEnd = useMemo(() => {
    if (clipMode === 'custom' && customRange) {
      return Number(Math.max(clipStart + 0.5, Math.min(customRange.end, duration)).toFixed(2));
    }
    if (clipMode === 'lyrics') return lyricBounds.end;
    return duration;
  }, [clipMode, clipStart, customRange, duration, lyricBounds.end]);

  const handleChangeTrimRange = useCallback(
    (nextStart: number, nextEnd: number) => {
      const clampedStart = Number(Math.max(0, Math.min(nextStart, Math.max(0, duration - 0.5))).toFixed(2));
      const clampedEnd = Number(Math.max(clampedStart + 0.5, Math.min(nextEnd, duration)).toFixed(2));
      setCustomRange({ start: clampedStart, end: clampedEnd });
      setClipMode('custom');
    },
    [duration]
  );

  const handleSetTrimStartHere = useCallback(() => {
    const t = Number(Math.max(0, Math.min(timeRef.current, Math.max(0, duration - 0.5))).toFixed(2));
    const currentEnd = customRange ? customRange.end : clipEnd;
    const nextEnd =
      currentEnd > t + 0.5 ? Math.min(duration, currentEnd) : Math.min(duration, Math.max(t + 15, t + 1));
    handleChangeTrimRange(t, nextEnd);
  }, [clipEnd, customRange, duration, handleChangeTrimRange]);

  const handleSetTrimEndHere = useCallback(() => {
    const t = Number(Math.max(0.5, Math.min(timeRef.current, duration)).toFixed(2));
    const currentStart = customRange ? customRange.start : clipStart;
    const nextStart = currentStart < t - 0.5 ? currentStart : Math.max(0, t - 15);
    handleChangeTrimRange(nextStart, t);
  }, [clipStart, customRange, duration, handleChangeTrimRange]);

  const handleSetTrimLength = useCallback(
    (seconds: number) => {
      const start = customRange ? customRange.start : clipStart;
      const nextEnd = Math.min(duration, start + seconds);
      handleChangeTrimRange(start, nextEnd);
    },
    [clipStart, customRange, duration, handleChangeTrimRange]
  );

  const handleResetTrim = useCallback(() => {
    setCustomRange(null);
    setClipMode('lyrics');
  }, []);

  const handleToggleTrimOpen = useCallback(() => {
    setTrimOpen((prev) => {
      const next = !prev;
      if (next && !customRange) {
        const initStart = clipStart;
        const initEnd = Math.min(duration, Math.max(initStart + 1, clipEnd));
        setCustomRange({ start: initStart, end: initEnd });
      }
      if (!next) {
        // Snap playhead inside chosen clip range when closing trimmer
        if (timeRef.current < clipStart || timeRef.current >= clipEnd - 0.05) {
          timeRef.current = clipStart;
          setCurrentTime(clipStart);
          if (audioRef.current && audioUrl) {
            audioRef.current.currentTime = clipStart;
          }
        }
      }
      return next;
    });
  }, [audioUrl, clipEnd, clipStart, customRange, duration]);

  const handleOpenTrimmer = useCallback(() => {
    if (!customRange) {
      const initStart = clipStart;
      const initEnd = Math.min(duration, Math.max(initStart + 15, clipEnd));
      setCustomRange({ start: initStart, end: initEnd });
    }
    setTrimOpen(true);
    setMobileTab('stage');
  }, [clipEnd, clipStart, customRange, duration]);

  const handleCycleClipMode = useCallback(() => {
    setClipMode((prev) => {
      if (prev === 'lyrics') return 'full';
      if (prev === 'full') return customRange ? 'custom' : 'lyrics';
      return 'lyrics';
    });
  }, [customRange]);

  const activeIndex = useMemo(() => {
    let active = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].time <= currentTime) active = i;
      else break;
    }
    if (active >= 0 && lyrics[active].endTime !== undefined && currentTime >= lyrics[active].endTime!) {
      return -1;
    }
    return active;
  }, [lyrics, currentTime]);

  const selectedLayer = useMemo(
    () => layers.find((l) => l.id === selectedLayerId) ?? null,
    [layers, selectedLayerId]
  );

  const selectedLayerAspect = useMemo(() => {
    if (!selectedLayer?.assetSrc) return 1;
    const gif = gifCacheRef.current.get(selectedLayer.assetSrc);
    if (gif && gif.width > 0 && gif.height > 0) return gif.width / gif.height;
    const img = imageCacheRef.current.get(selectedLayer.assetSrc);
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) return img.naturalWidth / img.naturalHeight;
    const vid = videoCacheRef.current.get(selectedLayer.assetSrc);
    if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) return vid.videoWidth / vid.videoHeight;
    return 1;
  }, [selectedLayer]);

  const handleAudioUpload = async (file: File) => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const url = URL.createObjectURL(file);
    audioFileRef.current = file;
    setAudioFileState(file);
    setAudioUrl(url);
    setAudioName(file.name);
    setAutoLyricSuggestion(null);
    setCustomRange(null);
    setTrimOpen(false);
    setIsPlaying(false);
    setCurrentTime(clipStart);
    timeRef.current = clipStart;
    setSettings((s) => (s.beatMode === 'bpm' ? { ...s, beatMode: 'audio' } : s));

    // Background LRCLIB auto-match based on MP3 filename
    const guessed = guessTrackFromFilename(file.name);
    if (guessed.query.length >= 3) {
      searchLrclib(guessed.query)
        .then((matches) => {
          const bestSynced = matches.find((m) => Boolean(m.syncedLyrics));
          if (bestSynced) {
            setAutoLyricSuggestion(bestSynced);
          }
        })
        .catch(() => {});
    }

    // Decode waveform peaks asynchronously for the timeline
    const peaks = await decodeAudioWaveform(file, 180);
    setWaveformPeaks(peaks);
  };

  const handleLoadDemoAudio = async () => {
    const demoFile = generateDemoBeatWavFile(16, 120);
    await handleAudioUpload(demoFile);
    trackEvent('demo_audio_load', '/editor', { lang, theme: saasTheme });
    setSettings((s) => ({
      ...s,
      title: s.title || 'NIGHT SHIFT',
      artist: s.artist || 'KINETIC DEMO',
      bpm: 120,
    }));
    setProjectStatus(STUDIO_COPY[lang].app.demoAudioLoaded);
    window.setTimeout(() => setProjectStatus(null), 2400);
  };

  const handleReplaceLayerAsset = useCallback((layerId: string, file: File) => {
    const isVideo = file.type.startsWith('video/');
    const url = URL.createObjectURL(file);
    mediaFilesByLayerIdRef.current.set(layerId, file);

    if (isVideo) {
      const vid = document.createElement('video');
      vid.src = url;
      vid.loop = true;
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      if (playingRef.current) vid.play().catch(() => {});
      videoCacheRef.current.set(url, vid);
    } else {
      const img = new Image();
      img.src = url;
      imageCacheRef.current.set(url, img);
      if (isGifAsset(file.name, file.type)) {
        gifDecodingRef.current.add(url);
        decodeAnimatedGif(file)
          .then((decoded) => {
            if (decoded) gifCacheRef.current.set(url, decoded);
          })
          .finally(() => {
            gifDecodingRef.current.delete(url);
          });
      }
    }

    setLayers((prev) =>
      prev.map((l) => {
        if (l.id !== layerId) return l;
        if (l.type === 'background') {
          return {
            ...l,
            visible: true,
            bgMediaType: isVideo ? 'video' : 'image',
            assetSrc: url,
            assetName: file.name,
            videoBlur: l.videoBlur ?? 0,
            videoDim: l.videoDim ?? 0.36,
          };
        }
        return {
          ...l,
          type: isVideo ? 'video' : 'image',
          assetSrc: url,
          assetName: file.name,
          visible: true,
          videoBlur: isVideo ? l.videoBlur ?? 2 : undefined,
          videoDim: isVideo ? l.videoDim ?? 0.35 : undefined,
        };
      })
    );
    setSelectedLayerId(layerId);
  }, []);

  const handleClearLayerAsset = useCallback((layerId: string) => {
    mediaFilesByLayerIdRef.current.delete(layerId);
    setLayers((prev) =>
      prev.map((l) =>
        l.id === layerId
          ? {
              ...l,
              bgMediaType: undefined,
              assetSrc: undefined,
              assetName: undefined,
            }
          : l
      )
    );
  }, []);

  const handleBackgroundUpload = useCallback(
    (file: File) => {
      const bgLayer = layers.find((l) => l.type === 'background');
      if (bgLayer) {
        handleReplaceLayerAsset(bgLayer.id, file);
      } else {
        handleAddMediaLayer(file, 0, 0);
      }
    },
    [handleReplaceLayerAsset, layers]
  );

  const handleClearBackground = useCallback(() => {
    const bgLayer = layers.find((l) => l.type === 'background');
    if (bgLayer) {
      handleClearLayerAsset(bgLayer.id);
    }
  }, [handleClearLayerAsset, layers]);

  const handleAddMediaLayer = useCallback((file: File, normX = 0, normY = 0) => {
    const isVideo = file.type.startsWith('video/');
    const url = URL.createObjectURL(file);

    if (isVideo) {
      const vid = document.createElement('video');
      vid.src = url;
      vid.loop = true;
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      if (playingRef.current) vid.play().catch(() => {});
      videoCacheRef.current.set(url, vid);
    } else {
      const img = new Image();
      img.src = url;
      imageCacheRef.current.set(url, img);
      if (isGifAsset(file.name, file.type)) {
        gifDecodingRef.current.add(url);
        decodeAnimatedGif(file)
          .then((decoded) => {
            if (decoded) gifCacheRef.current.set(url, decoded);
          })
          .finally(() => {
            gifDecodingRef.current.delete(url);
          });
      }
    }

    const newId = `${isVideo ? 'vid' : 'img'}-${Date.now()}`;
    mediaFilesByLayerIdRef.current.set(newId, file);
    const newLayer: LayerItem = {
      id: newId,
      name: file.name.replace(/\.[^/.]+$/, '').slice(0, 22) || (isVideo ? 'Video BG' : 'Image Asset'),
      type: isVideo ? 'video' : 'image',
      visible: true,
      opacity: isVideo ? 0.92 : 0.95,
      x: isVideo ? 0 : normX,
      y: isVideo ? 0 : normY,
      scale: isVideo ? 1.0 : 0.78,
      rotation: 0,
      beatReact: true,
      zoomMode: 'beat-pump',
      videoBlur: isVideo ? 2 : undefined,
      videoDim: isVideo ? 0.35 : undefined,
      assetSrc: url,
      assetName: file.name,
      seed: Math.floor(Math.random() * 100),
    };

    setLayers((prev) => {
      // Video backgrounds default right above 'background' layer; images right below 'lyrics'
      const insertIdx = isVideo
        ? Math.max(1, prev.findIndex((l) => l.type === 'background') + 1)
        : prev.findIndex((l) => l.type === 'lyrics');
      if (insertIdx === -1) return [...prev, newLayer];
      const next = [...prev];
      next.splice(insertIdx, 0, newLayer);
      return next;
    });
    setSelectedLayerId(newId);
  }, []);

  const handleAddVisualizerLayer = useCallback(() => {
    const newId = `vis-${Date.now()}`;
    const visLayer: LayerItem = {
      id: newId,
      name: 'Audio Visualizer',
      type: 'visualizer',
      visible: true,
      opacity: 0.88,
      x: 0,
      y: 0.32,
      scale: 1.0,
      rotation: 0,
      beatReact: true,
      visualizerStyle: 'bars',
    };
    setLayers((prev) => {
      const lyrIdx = prev.findIndex((l) => l.type === 'lyrics');
      if (lyrIdx === -1) return [...prev, visLayer];
      const next = [...prev];
      next.splice(lyrIdx, 0, visLayer);
      return next;
    });
    setSelectedLayerId(newId);
  }, []);

  const handleCoverUpload = (file: File) => {
    setCoverName(file.name);
    const firstImg = layers.find((l) => l.type === 'image');
    if (firstImg) {
      handleReplaceLayerAsset(firstImg.id, file);
    } else {
      handleAddMediaLayer(file, 0, 0);
    }
  };

  const handleApplyTemplate = useCallback((tpl: MotionTemplate) => {
    setSettings((prev) => ({
      ...prev,
      templateId: tpl.id,
      preset: tpl.preset,
      aspectRatio: tpl.aspectRatio,
      font: tpl.font,
      palette: tpl.palette,
      bpm: tpl.bpm,
      fontSizeScale: tpl.fontSizeScale,
      motionIntensity: tpl.motionIntensity,
      audioReactivity: tpl.audioReactivity,
      beatZoomStrength: tpl.beatZoomStrength,
      motionBlur: tpl.motionBlur,
      longShadow: tpl.longShadow,
    }));
    // Preserve any user-uploaded custom background (Video / GIF / PNG / JPG) across template switches
    setLayers((prevLayers) => {
      const prevBg = prevLayers.find((l) => l.type === 'background' && Boolean(l.assetSrc));
      const cloned = cloneTemplateLayers(tpl.layers)
        .filter((l) => l.type !== 'hud')
        .map((l) =>
          l.type === 'background' && prevBg
            ? {
                ...l,
                bgMediaType: prevBg.bgMediaType,
                assetSrc: prevBg.assetSrc,
                assetName: prevBg.assetName,
                videoBlur: prevBg.videoBlur,
                videoDim: prevBg.videoDim,
                cropZoom: prevBg.cropZoom,
                cropX: prevBg.cropX,
                cropY: prevBg.cropY,
                playbackSpeed: prevBg.playbackSpeed,
                beatReact: prevBg.beatReact,
              }
            : l
        );
      setSelectedLayerId(cloned.find((l) => l.type === 'image')?.id ?? cloned[0]?.id ?? null);
      return cloned;
    });
  }, []);

  // Apply ?template=<id> when landing directly on /editor?template=...
  const appliedQueryTemplateRef = useRef(false);
  useEffect(() => {
    if (appliedQueryTemplateRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tplId = params.get('template');
    if (tplId) {
      const found = MOTION_TEMPLATES.find((t) => t.id === tplId);
      if (found) {
        appliedQueryTemplateRef.current = true;
        handleApplyTemplate(found);
      }
    }
  }, [handleApplyTemplate]);

  const handleUseTemplateFromSaas = useCallback(
    (tpl: MotionTemplate) => {
      trackEvent('template_select', route, {
        lang,
        theme: saasTheme,
        meta: { templateId: tpl.id, templateName: tpl.name },
      });
      handleApplyTemplate(tpl);
      navigate('/editor', `?template=${encodeURIComponent(tpl.id)}`);
    },
    [handleApplyTemplate, lang, navigate, route, saasTheme]
  );

  const handleUpdateLayer = useCallback((id: string, patch: Partial<LayerItem>) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }, []);

  const handleMoveLayer = useCallback((id: string, direction: 'up' | 'down') => {
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return next;
    });
  }, []);

  const handleDeleteLayer = useCallback((id: string) => {
    setLayers((prev) => prev.filter((l) => l.id !== id));
    setSelectedLayerId((cur) => (cur === id ? null : cur));
  }, []);

  const handleMoveLyricTime = useCallback((id: string, newTime: number) => {
    setLyrics((prev) =>
      prev
        .map((line) => (line.id === id ? { ...line, time: Number(Math.max(0, newTime).toFixed(2)) } : line))
        .sort((a, b) => a.time - b.time)
    );
  }, []);

  const handleFitClipToLyrics = useCallback(
    (targetLyrics: LyricLine[] = lyrics) => {
      setClipMode('lyrics');
      setTrimOpen(false);
      if (targetLyrics.length === 0) return;
      const sorted = [...targetLyrics].sort((a, b) => a.time - b.time);
      const first = sorted[0].time;
      const start = first > 1.2 ? Math.max(0, Number((first - 0.5).toFixed(2))) : 0;
      timeRef.current = start;
      setCurrentTime(start);
      if (audioRef.current && audioUrl) {
        audioRef.current.currentTime = start;
      }
    },
    [audioUrl, lyrics]
  );

  const handleUpdateLyrics = useCallback(
    (nextLines: LyricLine[], autoJumpStart = false) => {
      setLyrics(nextLines);
      if (autoJumpStart) {
        handleFitClipToLyrics(nextLines);
      }
    },
    [handleFitClipToLyrics]
  );

  const handleSeek = useCallback(
    (t: number) => {
      const clamped = Math.max(0, Math.min(duration, t));
      timeRef.current = clamped;
      setCurrentTime(clamped);
      if (audioRef.current && audioUrl) {
        audioRef.current.currentTime = clamped;
      }
      for (const layer of layers) {
        if ((layer.type === 'video' || (layer.type === 'background' && layer.bgMediaType === 'video')) && layer.assetSrc) {
          const vid = videoCacheRef.current.get(layer.assetSrc);
          if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
            const localT = Math.max(0, clamped - (layer.startTime ?? 0)) * (layer.playbackSpeed ?? 1);
            vid.currentTime = localT % vid.duration;
          }
        }
      }
    },
    [audioUrl, duration, layers]
  );

  const handleTogglePlay = useCallback(async () => {
    const playStart = trimOpen ? 0 : clipStart;
    const playEnd = trimOpen ? duration : clipEnd;

    if (audioRef.current && audioUrl) {
      audioEngineRef.current.attach(audioRef.current);
      await audioEngineRef.current.resume();
      if (playingRef.current) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        if (audioRef.current.currentTime < playStart || audioRef.current.currentTime >= playEnd - 0.05) {
          audioRef.current.currentTime = playStart;
          timeRef.current = playStart;
          setCurrentTime(playStart);
        }
        await audioRef.current.play();
        setIsPlaying(true);
      }
      return;
    }

    if (!playingRef.current && (timeRef.current < playStart || timeRef.current >= playEnd - 0.05)) {
      timeRef.current = playStart;
      setCurrentTime(playStart);
    }
    setIsPlaying((p) => !p);
  }, [audioUrl, clipEnd, clipStart, duration, trimOpen]);

  const handleTapSync = useCallback(() => {
    if (lyrics.length === 0) return;
    const t = Number(timeRef.current.toFixed(2));
    setLyrics((prev) =>
      prev.map((line, idx) => (idx === syncPointer ? { ...line, time: t } : line))
    );
    if (syncPointer + 1 < lyrics.length) {
      setSyncPointer((p) => p + 1);
    } else {
      setIsSyncMode(false);
    }
  }, [lyrics.length, syncPointer]);

  const handleSaveCloudProject = async (saveAsNew: boolean) => {
    if (!user) return;
    setCloudBusy(true);
    setCloudBusyMessage(STUDIO_COPY[lang].app.preparingUpload);
    try {
      const saved = await saveCloudProject({
        projectId: saveAsNew ? null : activeCloudProjectId,
        userId: user.id,
        settings,
        lyrics,
        layers,
        audioFile: audioFileRef.current,
        existingAudioPath: saveAsNew ? null : cloudAudioPath,
        existingAudioName: audioName,
        mediaFilesByLayerId: mediaFilesByLayerIdRef.current,
        onProgress: (msg) => setCloudBusyMessage(msg),
      });
      setActiveCloudProjectId(saved.id);
      setCloudAudioPath(saved.audio_path);
      setProjectStatus(STUDIO_COPY[lang].app.savedToCloud);
      window.setTimeout(() => setProjectStatus(null), 2600);
    } finally {
      setCloudBusy(false);
      setCloudBusyMessage(null);
    }
  };

  const handleOpenCloudProject = async (record: CloudProjectRecord) => {
    setCloudBusy(true);
    setCloudBusyMessage(STUDIO_COPY[lang].app.loadingFromCloud);
    try {
      const hydrated = await loadCloudProject(record, (msg) => setCloudBusyMessage(msg));
      setSettings(hydrated.settings);
      setLyrics(hydrated.lyrics);
      setLayers(hydrated.layers);
      setActiveCloudProjectId(hydrated.record.id);
      setCloudAudioPath(hydrated.record.audio_path);
      mediaFilesByLayerIdRef.current.clear();

      if (hydrated.audioFile) {
        await handleAudioUpload(hydrated.audioFile);
      } else {
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        audioFileRef.current = null;
        setAudioFileState(null);
        setAudioUrl(null);
        setAudioName(null);
        setAudioDuration(null);
        setWaveformPeaks([]);
      }

      setProjectStatus(STUDIO_COPY[lang].app.projectLoadedNamed(hydrated.record.title));
      window.setTimeout(() => setProjectStatus(null), 2600);
      navigate('/editor');
    } finally {
      setCloudBusy(false);
      setCloudBusyMessage(null);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setUser(null);
    setActiveCloudProjectId(null);
    setCloudAudioPath(null);
  };

  const handleLoadProjectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const loaded = await parseProjectFile(file);
      setSettings(loaded.settings);
      setLyrics(loaded.lyrics);
      setLayers(loaded.layers);
      setProjectStatus(STUDIO_COPY[lang].app.projectLoaded);
      window.setTimeout(() => setProjectStatus(null), 2600);
    } catch (err) {
      setProjectStatus(err instanceof Error ? err.message : STUDIO_COPY[lang].app.projectOpenFailed);
    }
    e.target.value = '';
  };

  useEffect(() => {
    if (!isSyncMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTapSync();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSyncMode, handleTapSync]);

  // Studio keyboard shortcuts: Space play/pause, Ctrl/Cmd+Z undo/redo, Delete layer, Arrow nudge
  useEffect(() => {
    if (route !== '/editor') return;
    const onEditorKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (isTyping) return;
        e.preventDefault();
        handleRedo();
        return;
      }
      if (isTyping) return;

      if (e.code === 'Space' && !isSyncMode && !isExporting) {
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLayerId && !isExporting) {
        const sel = layers.find((l) => l.id === selectedLayerId);
        if (sel && (sel.type === 'image' || sel.type === 'video' || sel.type === 'visualizer')) {
          e.preventDefault();
          handleDeleteLayer(sel.id);
        }
        return;
      }

      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) &&
        selectedLayerId &&
        !isExporting
      ) {
        const sel = layers.find((l) => l.id === selectedLayerId);
        if (sel && sel.type !== 'background' && sel.type !== 'hud') {
          e.preventDefault();
          const step = e.shiftKey ? 0.05 : 0.01;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          handleUpdateLayer(sel.id, {
            x: Number(Math.max(-0.6, Math.min(0.6, sel.x + dx)).toFixed(3)),
            y: Number(Math.max(-0.6, Math.min(0.6, sel.y + dy)).toFixed(3)),
          });
        }
      }
    };
    window.addEventListener('keydown', onEditorKeyDown);
    return () => window.removeEventListener('keydown', onEditorKeyDown);
  }, [
    handleDeleteLayer,
    handleRedo,
    handleTogglePlay,
    handleUndo,
    handleUpdateLayer,
    isExporting,
    isSyncMode,
    layers,
    route,
    selectedLayerId,
  ]);

  // Main 60fps render loop (active only on /editor so SaaS pages stay lightweight)
  useEffect(() => {
    if (route !== '/editor') return;
    let rafId = 0;

    const tick = (now: number) => {
      const dt = lastFrameRef.current ? Math.min(0.1, (now - lastFrameRef.current) / 1000) : 0;
      lastFrameRef.current = now;

      let t = timeRef.current;
      const activeStopEnd = isExporting ? clipEnd : trimOpen ? duration : clipEnd;
      if (playingRef.current) {
        if (audioRef.current && audioUrl) {
          t = audioRef.current.currentTime;
          if (audioRef.current.ended || t >= activeStopEnd) {
            audioRef.current.pause();
            t = Math.min(t, activeStopEnd);
            setIsPlaying(false);
          }
        } else {
          t += dt;
          if (t >= activeStopEnd) {
            t = activeStopEnd;
            setIsPlaying(false);
          }
        }
        timeRef.current = t;
        setCurrentTime(t);
      }

      const metrics = audioEngineRef.current.sampleMetrics(
        playingRef.current,
        t,
        settings.bpm,
        settings.beatMode
      );
      setBeatLevel(Math.max(metrics.bass, metrics.beatHit));

      if (isExporting) {
        const span = Math.max(0.1, clipEnd - clipStart);
        setExportProgress(Math.max(0, Math.min(1, (t - clipStart) / span)));
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const targetDims = getExportDimensions(settings.aspectRatio, settings.exportConfig.resolution);
        if (canvas.width !== targetDims.width || canvas.height !== targetDims.height) {
          canvas.width = targetDims.width;
          canvas.height = targetDims.height;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          renderFrame({
            ctx,
            width: targetDims.width,
            height: targetDims.height,
            time: t,
            duration,
            lyrics,
            layers,
            settings,
            metrics,
            imageCache: imageCacheRef.current,
            gifCache: gifCacheRef.current,
            videoCache: videoCacheRef.current,
            selectedLayerId,
            isExporting,
          });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [audioUrl, clipEnd, clipStart, duration, isExporting, layers, lyrics, route, selectedLayerId, settings, trimOpen]);

  const handleCancelExport = useCallback(async () => {
    if (cancelServerRenderRef.current) {
      await cancelServerRenderRef.current();
      cancelServerRenderRef.current = null;
    }
  }, []);

  const handleStartExport = async () => {
    setExportError(null);
    if (exportUrl) {
      URL.revokeObjectURL(exportUrl);
      setExportUrl(null);
    }

    const { fps, resolution, format } = settings.exportConfig;
    const isWebmExplicit = format === 'webm';

    // PRIMARY PATH: Full deterministic server-side rendering on InstaBox (no MediaRecorder, no device lag)
    if (serverRenderCaps.available && !isWebmExplicit) {
      trackEvent('export_start', '/editor', {
        lang,
        theme: saasTheme,
        meta: { format, resolution, fps, templateId: settings.templateId, engine: 'instabox' },
      });
      setTrimOpen(false);
      setIsExporting(true);
      setExportProgress(0.01);
      setExportStatusText(
        lang === 'en' ? 'Preparing InstaBox server render...' : 'Menyiapkan render server InstaBox...'
      );
      cancelServerRenderRef.current = null;

      try {
        const result = await runInstaBoxServerRender({
          capabilities: serverRenderCaps,
          settings,
          lyrics,
          layers,
          clipStart,
          clipEnd,
          duration,
          audioFile: audioFileRef.current,
          mediaFilesByLayerId: mediaFilesByLayerIdRef.current,
          onProgress: (prog, msg) => {
            setExportProgress(prog);
            setExportStatusText(msg);
          },
          onJobCreated: (cancelFn) => {
            cancelServerRenderRef.current = cancelFn;
          },
        });

        trackEvent('export_complete', '/editor', {
          lang,
          theme: saasTheme,
          meta: { format: result.ext, resolution, fps, engine: 'instabox' },
        });
        setExportExt(result.ext);
        setExportHasAudio(result.hasAudio);
        setExportUrl(URL.createObjectURL(result.blob));
        setExportStatusText(null);
        setIsExporting(false);
        setExportProgress(1);
        cancelServerRenderRef.current = null;
        return;
      } catch (serverErr) {
        cancelServerRenderRef.current = null;
        const errMsg = serverErr instanceof Error ? serverErr.message : 'Server render gagal.';
        // If user cancelled explicitly, stop without falling back to browser recorder
        if (errMsg.toLowerCase().includes('batal') || errMsg.toLowerCase().includes('cancel')) {
          setIsExporting(false);
          setExportStatusText(null);
          setExportError(errMsg);
          return;
        }
        setIsExporting(false);
        setExportStatusText(null);
        setExportError(errMsg);
        return;
      }
    }

    const canvas = canvasRef.current;
    if (!canvas) {
      setIsExporting(false);
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setIsExporting(false);
      setExportError(STUDIO_COPY[lang].app.mediaRecorderUnsupported);
      return;
    }

    try {
      trackEvent('export_start', '/editor', {
        lang,
        theme: saasTheme,
        meta: { format, resolution, fps, templateId: settings.templateId, engine: 'browser' },
      });
      const targetDims = getExportDimensions(settings.aspectRatio, resolution);
      canvas.width = targetDims.width;
      canvas.height = targetDims.height;

      const hasAudio = Boolean(audioRef.current && audioUrl);
      const canvasStream = canvas.captureStream(fps);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      // Seek & start audio FIRST so Web Audio MediaStreamDestination is actively streaming samples before MediaRecorder starts
      if (hasAudio && audioRef.current) {
        audioEngineRef.current.attach(audioRef.current);
        await audioEngineRef.current.resume();

        audioRef.current.pause();
        audioRef.current.currentTime = clipStart;
        if (audioRef.current.seeking) {
          await new Promise<void>((resolve) => {
            const el = audioRef.current;
            if (!el) return resolve();
            const done = () => {
              el.removeEventListener('seeked', done);
              resolve();
            };
            el.addEventListener('seeked', done, { once: true });
            window.setTimeout(done, 400);
          });
        }

        const audioStream = audioEngineRef.current.getStreamDestination();
        if (audioStream) {
          const audioTracks = audioStream.getAudioTracks();
          audioTracks.forEach((tr) => {
            tr.enabled = true;
          });
          tracks.push(...audioTracks);
        }
      }

      const audioTracksIncluded = tracks.some((tr) => tr.kind === 'audio');
      const wantsTranscode =
        format === 'mp4' || format === 'mov' || format === 'mov-alpha' || format === 'auto';
      const targetFormat: 'mp4' | 'mov' | 'mov-alpha' =
        format === 'mov' || format === 'mov-alpha' ? format : 'mp4';
      const targetExt = targetFormat === 'mp4' ? 'mp4' : 'mov';

      setExportHasAudio(
        wantsTranscode ? Boolean(audioFileRef.current) || audioTracksIncluded : audioTracksIncluded
      );

      // Chrome/Edge/Firefox (Android, Windows, Linux): record clean WebM then transcode via ffmpeg/FFmpeg.wasm.
      // iPhone/iPad/macOS Safari: record Safari's native H.264+AAC MP4 directly (Safari does not support WebM).
      const isSafari = isAppleSafariBrowser();
      const combinedStream = new MediaStream(tracks);
      const { mimeType, ext: recordedExt } = pickBestRecordingMime(
        targetFormat === 'mov-alpha',
        !isSafari
      );

      const bitrate = resolution === '1080p' ? (fps === 60 ? 12_000_000 : 8_000_000) : 5_000_000;
      const recorderOptions: MediaRecorderOptions = {
        videoBitsPerSecond: bitrate,
        audioBitsPerSecond: 192_000,
      };
      if (mimeType) {
        recorderOptions.mimeType = mimeType;
      }

      const recorder = new MediaRecorder(combinedStream, recorderOptions);
      const actualMime = recorder.mimeType || mimeType || (recordedExt === 'mp4' ? 'video/mp4' : 'video/webm');
      const actualExt: 'mp4' | 'webm' = actualMime.includes('mp4') ? 'mp4' : 'webm';

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const jobClipStart = clipStart;
      const jobClipDuration = Math.max(0.5, clipEnd - clipStart);

      recorder.onstop = async () => {
        const recordedBlob = new Blob(chunks, { type: actualMime });

        // Only skip FFmpeg.wasm shortcut on genuine Apple Safari where native MP4 already uses Apple H.264+AAC
        const isNativeIosMp4Ready =
          isSafari &&
          !hasMp4Server &&
          targetFormat === 'mp4' &&
          actualExt === 'mp4' &&
          (audioTracksIncluded || !audioFileRef.current);

        if (wantsTranscode && !isNativeIosMp4Ready) {
          // 1. Fast path: local / InstaBox native ffmpeg-static server if available
          if (hasMp4Server) {
            try {
              setExportStatusText(
                targetFormat === 'mov-alpha'
                  ? STUDIO_COPY[lang].app.renderingMovAlpha
                  : STUDIO_COPY[lang].app.convertingVideo(targetExt.toUpperCase())
              );
              const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

              if (audioFileRef.current) {
                const extMatch = audioFileRef.current.name.split('.').pop() || 'mp3';
                const audioRes = await fetch('/api/export-mp4/audio', {
                  method: 'POST',
                  headers: {
                    'x-job-id': jobId,
                    'x-audio-ext': extMatch,
                  },
                  body: audioFileRef.current,
                });
                if (!audioRes.ok) throw new Error(STUDIO_COPY[lang].app.uploadAudioFailed);
              }

              const outRes = await fetch('/api/export-mp4/render', {
                method: 'POST',
                headers: {
                  'x-job-id': jobId,
                  'x-clip-start': String(jobClipStart),
                  'x-clip-duration': String(jobClipDuration),
                  'x-fps': String(fps),
                  'x-input-ext': actualExt,
                  'x-output-format': targetFormat,
                },
                body: recordedBlob,
              });

              const ct = outRes.headers.get('content-type') || '';
              if (!outRes.ok || (!ct.includes('video/mp4') && !ct.includes('video/quicktime'))) {
                const errMsg = await outRes.text();
                throw new Error(errMsg || STUDIO_COPY[lang].app.conversionFailed(targetExt.toUpperCase()));
              }

              const outBlob = await outRes.blob();
              trackEvent('export_complete', '/editor', {
                lang,
                theme: saasTheme,
                meta: { format: targetFormat, resolution, fps },
              });
              setExportExt(targetExt);
              setExportHasAudio(Boolean(audioFileRef.current));
              setExportUrl(URL.createObjectURL(outBlob));
              setExportStatusText(null);
              setIsExporting(false);
              setExportProgress(1);
              return;
            } catch {
              // Fall through to browser FFmpeg.wasm below
            }
          }

          // 2. Serverless / Vercel path: 100% client-side FFmpeg.wasm in browser (lazy-loaded on demand)
          try {
            const { transcodeInBrowser } = await import('./engine/ffmpegWasm');
            const result = await transcodeInBrowser({
              videoBlob: recordedBlob,
              inputExt: actualExt,
              audioFile: audioFileRef.current,
              clipStart: jobClipStart,
              clipDuration: jobClipDuration,
              fps,
              format: targetFormat,
              onStatus: (msg) => setExportStatusText(msg),
            });
            trackEvent('export_complete', '/editor', {
              lang,
              theme: saasTheme,
              meta: { format: targetFormat, resolution, fps },
            });
            setExportExt(result.ext);
            setExportHasAudio(Boolean(audioFileRef.current));
            setExportUrl(URL.createObjectURL(result.blob));
            setExportStatusText(null);
            setIsExporting(false);
            setExportProgress(1);
            return;
          } catch (wasmErr) {
            setExportError(
              STUDIO_COPY[lang].app.conversionFallback(
                targetExt.toUpperCase(),
                wasmErr instanceof Error ? wasmErr.message : 'error',
                actualExt.toUpperCase()
              )
            );
          }
        }

        trackEvent('export_complete', '/editor', {
          lang,
          theme: saasTheme,
          meta: { format: actualExt, resolution, fps },
        });
        setExportExt(actualExt);
        setExportHasAudio(audioTracksIncluded);
        setExportUrl(URL.createObjectURL(recordedBlob));
        setExportStatusText(null);
        setIsExporting(false);
        setExportProgress(1);
      };

      setTrimOpen(false);
      setIsExporting(true);
      setExportStatusText(null);
      setExportProgress(0);
      timeRef.current = clipStart;
      setCurrentTime(clipStart);
      playingRef.current = true;
      setIsPlaying(true);

      if (hasAudio && audioRef.current) {
        await audioRef.current.play();
      }

      recorder.start(200);

      const checkStop = window.setInterval(() => {
        if (!playingRef.current || timeRef.current >= clipEnd - 0.05) {
          window.clearInterval(checkStop);
          if (audioRef.current && !audioRef.current.paused) {
            audioRef.current.pause();
          }
          playingRef.current = false;
          setIsPlaying(false);
          if (recorder.state === 'recording') {
            recorder.stop();
          }
        }
      }, 100);
    } catch (err) {
      playingRef.current = false;
      setIsPlaying(false);
      setIsExporting(false);
      setExportError(err instanceof Error ? err.message : STUDIO_COPY[lang].app.recordFailed);
    }
  };

  const appT = STUDIO_COPY[lang].app;
  const routeFallback = <div className="saas-route-loading">{appT.loading}</div>;

  const cloudModalNode = cloudModalOpen ? (
    <Suspense fallback={null}>
      <CloudModal
        open={cloudModalOpen}
        lang={lang}
        theme={saasTheme}
        user={user}
        isPasswordRecovery={isPasswordRecovery}
        activeProjectId={activeCloudProjectId}
        currentTitle={settings.title}
        hasAudio={Boolean(audioFileRef.current || cloudAudioPath)}
        isBusy={cloudBusy}
        busyMessage={cloudBusyMessage}
        onClose={() => {
          setCloudModalOpen(false);
          setIsPasswordRecovery(false);
        }}
        onClearPasswordRecovery={() => setIsPasswordRecovery(false)}
        onSaveCurrent={handleSaveCloudProject}
        onOpenProject={handleOpenCloudProject}
        onSignOut={handleSignOut}
      />
    </Suspense>
  ) : null;

  if (route === '/') {
    return (
      <Suspense fallback={routeFallback}>
        <LandingPage
          theme={saasTheme}
          lang={lang}
          user={user}
          hasLocalProject={Boolean(savedBoot)}
          onNavigate={(next) => navigate(next)}
          onToggleTheme={handleToggleSaasTheme}
          onToggleLang={handleToggleLang}
          onOpenAuth={() => setCloudModalOpen(true)}
          onUseTemplate={handleUseTemplateFromSaas}
        />
        {cloudModalNode}
      </Suspense>
    );
  }

  if (route === '/templates') {
    return (
      <Suspense fallback={routeFallback}>
        <TemplatesPage
          theme={saasTheme}
          lang={lang}
          user={user}
          onNavigate={(next) => navigate(next)}
          onToggleTheme={handleToggleSaasTheme}
          onToggleLang={handleToggleLang}
          onOpenAuth={() => setCloudModalOpen(true)}
          onUseTemplate={handleUseTemplateFromSaas}
        />
        {cloudModalNode}
      </Suspense>
    );
  }

  if (route === '/docs') {
    return (
      <Suspense fallback={routeFallback}>
        <DocsPage
          theme={saasTheme}
          lang={lang}
          user={user}
          onNavigate={(next) => navigate(next)}
          onToggleTheme={handleToggleSaasTheme}
          onToggleLang={handleToggleLang}
          onOpenAuth={() => setCloudModalOpen(true)}
        />
        {cloudModalNode}
      </Suspense>
    );
  }

  if (route === '/dashboard') {
    return (
      <Suspense fallback={routeFallback}>
        <DashboardPage
          theme={saasTheme}
          lang={lang}
          user={user}
          isAdmin={isAdminUser}
          hasLocalProject={Boolean(savedBoot)}
          localProjectTitle={settings.title}
          activeCloudProjectId={activeCloudProjectId}
          isBusy={cloudBusy}
          busyMessage={cloudBusyMessage}
          onNavigate={(next) => navigate(next)}
          onToggleTheme={handleToggleSaasTheme}
          onToggleLang={handleToggleLang}
          onOpenAuth={() => setCloudModalOpen(true)}
          onOpenCloudProject={handleOpenCloudProject}
          onSignOut={handleSignOut}
        />
        {cloudModalNode}
      </Suspense>
    );
  }

  if (route === '/admin') {
    return (
      <Suspense fallback={routeFallback}>
        <AdminPage
          theme={saasTheme}
          lang={lang}
          user={user}
          onNavigate={(next) => navigate(next)}
          onToggleTheme={handleToggleSaasTheme}
          onToggleLang={handleToggleLang}
          onOpenAuth={() => setCloudModalOpen(true)}
        />
        {cloudModalNode}
      </Suspense>
    );
  }

  if (route === '/privacy' || route === '/terms') {
    return (
      <Suspense fallback={routeFallback}>
        <LegalPage
          mode={route === '/privacy' ? 'privacy' : 'terms'}
          theme={saasTheme}
          lang={lang}
          user={user}
          onNavigate={(next) => navigate(next)}
          onToggleTheme={handleToggleSaasTheme}
          onToggleLang={handleToggleLang}
          onOpenAuth={() => setCloudModalOpen(true)}
        />
        {cloudModalNode}
      </Suspense>
    );
  }

  const edHeader = UI_COPY[lang].editorHeader;
  const navCopy = UI_COPY[lang].nav;

  return (
    <div className="studio-shell" data-theme={saasTheme}>
      <header className="studio-header">
        <div className="brand">
          <button
            type="button"
            className="studio-brand-home-btn"
            onClick={() => navigate('/')}
            title={edHeader.backHome}
          >
            <BrandLogo size={28} showWordmark={false} boxed />
            <h1>
              <span className="brand-full">KINETIC</span>
              <span className="brand-short">KINETIC</span>
            </h1>
          </button>
          <nav className="editor-nav-links" aria-label={appT.pageNavLabel}>
            <button type="button" onClick={() => navigate('/templates')}>
              {edHeader.templates}
            </button>
            <button type="button" onClick={() => navigate('/docs')}>
              {edHeader.docs}
            </button>
            <button type="button" onClick={() => navigate('/dashboard')}>
              {edHeader.dashboard}
            </button>
          </nav>
          {projectStatus && <span className="status-pill">{projectStatus}</span>}
        </div>

        <div className="header-actions">
          <div className="header-utility-group">
            <button
              type="button"
              className="btn-ghost"
              onClick={handleUndo}
              disabled={!canUndo || isExporting}
              title={lang === 'en' ? 'Undo (Ctrl+Z)' : 'Urungkan (Ctrl+Z)'}
              aria-label={lang === 'en' ? 'Undo' : 'Urungkan'}
            >
              ↶
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={handleRedo}
              disabled={!canRedo || isExporting}
              title={lang === 'en' ? 'Redo (Ctrl+Shift+Z)' : 'Ulangi (Ctrl+Shift+Z)'}
              aria-label={lang === 'en' ? 'Redo' : 'Ulangi'}
            >
              ↷
            </button>
          </div>
          <div className="header-utility-group">
            <button
              type="button"
              className="btn-ghost header-theme-btn"
              onClick={handleToggleSaasTheme}
              title={saasTheme === 'dark' ? navCopy.switchToLight : navCopy.switchToDark}
              aria-label={saasTheme === 'dark' ? navCopy.switchToLight : navCopy.switchToDark}
            >
              <span className="theme-dot-mini" aria-hidden="true" />
              <span>{saasTheme === 'dark' ? navCopy.themeLight : navCopy.themeDark}</span>
            </button>
            <button
              type="button"
              className="btn-ghost header-lang-btn"
              onClick={handleToggleLang}
              title={navCopy.switchLangLabel}
              aria-label={navCopy.switchLangLabel}
            >
              {lang === 'id' ? 'ID' : 'EN'}
            </button>
          </div>
          <input
            ref={projectFileRef}
            type="file"
            accept=".json,.lirikproj.json"
            className="sr-only"
            onChange={handleLoadProjectFile}
          />
          <button
            type="button"
            className="btn-ghost header-json-btn"
            onClick={() => {
              downloadProjectJson(settings, lyrics, layers);
              setProjectStatus(appT.projectSavedJson);
              window.setTimeout(() => setProjectStatus(null), 2400);
            }}
          >
            {edHeader.saveJson}
          </button>
          <button
            type="button"
            className="btn-ghost header-json-btn"
            onClick={() => projectFileRef.current?.click()}
          >
            {edHeader.openJson}
          </button>
          <button
            type="button"
            className={`btn-cloud-nav ${user ? 'is-signed-in' : ''}`}
            onClick={() => setCloudModalOpen(true)}
          >
            {user ? edHeader.cloudSignedIn : edHeader.cloudGuest}
          </button>

          {/* Tablet-only sidebar switcher (900px - 1219px) */}
          <div className="tablet-sidebar-switch" role="group" aria-label={appT.tabletSwitchLabel}>
            <button
              type="button"
              className={mobileTab === 'lyrics' ? 'is-active' : ''}
              onClick={() => setMobileTab('lyrics')}
            >
              {appT.tabletLyrics}
            </button>
            <button
              type="button"
              className={mobileTab !== 'lyrics' ? 'is-active' : ''}
              onClick={() => setMobileTab('style')}
            >
              {appT.tabletStyle}
            </button>
          </div>
        </div>
      </header>

      <Suspense fallback={routeFallback}>
        <div className={`studio-workspace tab-${mobileTab}`}>
          <LyricEditor
            lang={lang}
            lyrics={lyrics}
            currentTime={currentTime}
            activeIndex={activeIndex}
            clipMode={clipMode}
            clipStart={clipStart}
            clipEnd={clipEnd}
            isSyncMode={isSyncMode}
            syncPointer={syncPointer}
            audioName={audioName}
            audioFile={audioFileState}
            audioDuration={audioDuration}
            coverName={coverName}
            bgMediaName={layers.find((l) => l.type === 'background' && Boolean(l.assetSrc))?.assetName ?? null}
            isSignedIn={Boolean(user)}
            autoSuggestion={autoLyricSuggestion}
            onDismissSuggestion={() => setAutoLyricSuggestion(null)}
            onApplyMetadata={(title, artist) =>
              setSettings((s) => ({ ...s, title, artist }))
            }
            onOpenLogin={() => setCloudModalOpen(true)}
            onOpenTrimmer={handleOpenTrimmer}
            onAudioUpload={handleAudioUpload}
            onLoadDemoAudio={handleLoadDemoAudio}
            onCoverUpload={handleCoverUpload}
          onBackgroundUpload={handleBackgroundUpload}
          onClearBackground={handleClearBackground}
          onUpdateLyrics={handleUpdateLyrics}
          onSeek={handleSeek}
          onFitClipToLyrics={() => handleFitClipToLyrics(lyrics)}
          onToggleSyncMode={() => {
            setSyncPointer(0);
            setIsSyncMode((v) => !v);
          }}
          onTapSync={handleTapSync}
          onLoadSample={() => handleUpdateLyrics(SAMPLE_LYRICS, true)}
        />

        <StageCanvas
          lang={lang}
          canvasRef={canvasRef}
          aspectRatio={settings.aspectRatio}
          beatMode={settings.beatMode}
          cameraMode={settings.cameraMode}
          hasAudio={Boolean(audioUrl)}
          isPlaying={isPlaying}
          currentTime={currentTime}
          clipStart={clipStart}
          clipEnd={clipEnd}
          clipMode={clipMode}
          trimOpen={trimOpen}
          duration={duration}
          beatLevel={beatLevel}
          waveformPeaks={waveformPeaks}
          lyrics={lyrics}
          layers={layers}
          isExporting={isExporting}
          isSyncMode={isSyncMode}
          syncPointer={syncPointer}
          totalLines={lyrics.length}
          selectedLayer={selectedLayer}
          selectedLayerAspect={selectedLayerAspect}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onMoveLyricTime={handleMoveLyricTime}
          onCycleClipMode={handleCycleClipMode}
          onToggleTrimOpen={handleToggleTrimOpen}
          onChangeTrimRange={handleChangeTrimRange}
          onSetTrimStartHere={handleSetTrimStartHere}
          onSetTrimEndHere={handleSetTrimEndHere}
          onSetTrimLength={handleSetTrimLength}
          onResetTrim={handleResetTrim}
          onAspectChange={(ratio) => setSettings((s) => ({ ...s, aspectRatio: ratio }))}
          onBeatModeChange={(beatMode) => setSettings((s) => ({ ...s, beatMode }))}
          onCameraModeChange={(cameraMode) => setSettings((s) => ({ ...s, cameraMode }))}
          onDropMediaOnStage={handleAddMediaLayer}
          onSelectLayer={setSelectedLayerId}
          onUpdateLayer={handleUpdateLayer}
        />

        <InspectorPanel
          lang={lang}
          settings={settings}
          layers={layers}
          selectedLayerId={selectedLayerId}
          currentTime={currentTime}
          clipStart={clipStart}
          clipEnd={clipEnd}
          duration={duration}
          isExporting={isExporting}
          exportStatusText={exportStatusText}
          exportProgress={exportProgress}
          exportUrl={exportUrl}
          exportExt={exportExt}
          exportHasAudio={exportHasAudio}
          exportError={exportError}
          serverRenderAvailable={serverRenderCaps.available}
          onCancelExport={serverRenderCaps.available ? handleCancelExport : undefined}
          onChangeSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
          onChangeFx={(patch: Partial<PostFxSettings>) =>
            setSettings((s) => ({ ...s, fx: { ...s.fx, ...patch } }))
          }
          onApplyTemplate={handleApplyTemplate}
          onSelectLayer={setSelectedLayerId}
          onUpdateLayer={handleUpdateLayer}
          onMoveLayer={handleMoveLayer}
          onDeleteLayer={handleDeleteLayer}
          onAddMediaLayer={(file) => handleAddMediaLayer(file, 0, 0)}
          onAddVisualizerLayer={handleAddVisualizerLayer}
          onReplaceLayerAsset={handleReplaceLayerAsset}
          onClearLayerAsset={handleClearLayerAsset}
          onStartExport={handleStartExport}
        />
        </div>
      </Suspense>

      {/* Dedicated Mobile Bottom Navigation Bar (< 900px) */}
      <nav className="mobile-bottom-nav" aria-label={appT.mobileNavLabel}>
        <button
          type="button"
          className={mobileTab === 'stage' ? 'is-active' : ''}
          onClick={() => setMobileTab('stage')}
        >
          <span>{appT.mobileStage}</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'lyrics' ? 'is-active' : ''}
          onClick={() => setMobileTab('lyrics')}
        >
          <span>{appT.mobileLyrics}</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'style' ? 'is-active' : ''}
          onClick={() => setMobileTab('style')}
        >
          <span>{appT.mobileStyle}</span>
        </button>
      </nav>

      {cloudModalNode}

      <audio
        ref={audioRef}
        src={audioUrl ?? undefined}
        onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration)}
        className="sr-only"
      />
    </div>
  );
};

export default App;
