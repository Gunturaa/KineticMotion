import React, { useRef, useState } from 'react';
import { isGifAsset } from '../engine/gifDecoder';
import { AppLang, getTemplateDescription, STUDIO_COPY } from '../lib/i18n';
import { MOTION_TEMPLATES } from '../templates';
import {
  BeatMode,
  CameraFollowMode,
  ExportFormat,
  ExportFps,
  ExportResolution,
  ImageZoomMode,
  LayerItem,
  LyricFontId,
  MediaCropRatio,
  MotionTemplate,
  PALETTES,
  PaletteId,
  PostFxSettings,
  ProjectSettings,
  StylePresetId,
  TypingAnimationMode,
  VisualizerStyle,
} from '../types';
import { formatTime } from '../utils/lrc';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeOffIcon,
  ImageIcon,
  PlusIcon,
  RecordIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';

type InspectorTab = 'templates' | 'layers' | 'style';

interface InspectorPanelProps {
  lang?: AppLang;
  settings: ProjectSettings;
  layers: LayerItem[];
  selectedLayerId: string | null;
  currentTime: number;
  clipStart: number;
  clipEnd: number;
  duration: number;
  isExporting: boolean;
  exportStatusText: string | null;
  exportProgress: number;
  exportUrl: string | null;
  exportExt: string;
  exportHasAudio: boolean;
  exportError: string | null;
  serverRenderAvailable?: boolean;
  onCancelExport?: () => void;
  onChangeSettings: (patch: Partial<ProjectSettings>) => void;
  onChangeFx: (patch: Partial<PostFxSettings>) => void;
  onApplyTemplate: (template: MotionTemplate) => void;
  onSelectLayer: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<LayerItem>) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onDeleteLayer: (id: string) => void;
  onAddMediaLayer: (file: File) => void;
  onAddVisualizerLayer: () => void;
  onReplaceLayerAsset: (id: string, file: File) => void;
  onClearLayerAsset: (id: string) => void;
  onStartExport: () => void;
}

const PRESETS: { id: StylePresetId; name: string }[] = [
  { id: 'codin-red-macro', name: 'Red Cursor Macro Code (Ref)' },
  { id: 'malfurra-autocomplete', name: 'Autocomplete Reflection (Ref)' },
  { id: 'codin-sketch-code', name: 'Fairy.js Vector Sketch (Ref)' },
  { id: 'code-rain', name: 'Code Rain IDE' },
  { id: 'macos-vscode', name: 'macOS VS Code' },
  { id: 'macos-terminal', name: 'macOS Terminal Zsh' },
  { id: 'macos-spotlight', name: 'macOS Spotlight ⌘K' },
  { id: 'macos-finder', name: 'macOS Finder Folders' },
  { id: 'git-diff', name: 'Git Diff Commit' },
  { id: 'nvim-crt', name: 'Neovim CRT Matrix' },
  { id: 'json-api', name: 'JSON API Stream' },
  { id: 'build-log', name: 'CI Build Runner' },
  { id: 'notebook-cell', name: 'macOS Jupyter Cell' },
  { id: 'spotify-lyrics', name: 'Spotify Camera Lyrics' },
  { id: 'echo-stack', name: 'Echo Stack Type (OM)' },
  { id: 'neon-outline', name: 'Neon Outline Type (OM)' },
  { id: 'shutter-bands', name: 'Shutter Bands (OM)' },
  { id: 'corner-frames', name: 'Corner Frames HUD (OM)' },
  { id: 'one-bit-dither', name: 'One-Bit Dither (OM)' },
  { id: 'aurora-gradient', name: 'Aurora Gradient (OM)' },
  { id: 'collage-whip', name: 'Collage Whip-Pan' },
  { id: 'pop-starburst', name: 'Pop-Punk Starburst' },
  { id: 'polaroid-cinema', name: 'Polaroid Cinema' },
  { id: 'chat-os-pop', name: 'Chat & OS Pop' },
  { id: 'camera-stack', name: '3D Camera Stack' },
  { id: 'threshold-glitch', name: 'Threshold Glitch' },
  { id: 'swiss-kinetic', name: 'Swiss Kinetic' },
];

const FONTS: LyricFontId[] = [
  'Archivo Black',
  'Syne',
  'Bebas Neue',
  'Instrument Serif',
  'JetBrains Mono',
];

const ZOOM_MODE_IDS: ImageZoomMode[] = ['beat-pump', 'zoom-in', 'zoom-out', 'static'];

const VIS_STYLES: { id: VisualizerStyle; label: string }[] = [
  { id: 'bars', label: 'Spectrum Bars' },
  { id: 'wave', label: 'Oscilloscope Wave' },
  { id: 'ring', label: 'Circular Ring' },
];

const CROP_RATIO_IDS: MediaCropRatio[] = ['original', '1:1', '4:5', '16:9', '9:16', 'circle'];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  lang = 'id',
  settings,
  layers,
  selectedLayerId,
  currentTime,
  clipStart,
  clipEnd,
  duration,
  isExporting,
  exportStatusText,
  exportProgress,
  exportUrl,
  exportExt,
  exportHasAudio,
  exportError,
  serverRenderAvailable = false,
  onCancelExport,
  onChangeSettings,
  onChangeFx,
  onApplyTemplate,
  onSelectLayer,
  onUpdateLayer,
  onMoveLayer,
  onDeleteLayer,
  onAddMediaLayer,
  onAddVisualizerLayer,
  onReplaceLayerAsset,
  onClearLayerAsset,
  onStartExport,
}) => {
  const t = STUDIO_COPY[lang].inspector;
  const [activeTab, setActiveTab] = useState<InspectorTab>('templates');
  const [templateFilter, setTemplateFilter] = useState<'all' | 'coding' | 'kinetic'>('all');
  const [dragLayerId, setDragLayerId] = useState<string | null>(null);
  const [isDropZoneHover, setIsDropZoneHover] = useState(false);
  const tapTimesRef = useRef<number[]>([]);

  const addImageRef = useRef<HTMLInputElement>(null);
  const addVideoRef = useRef<HTMLInputElement>(null);
  const replaceFileRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<string | null>(null);

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? null;
  const displayLayers = [...layers].reverse();

  const triggerReplaceAsset = (layerId: string) => {
    replaceTargetRef.current = layerId;
    replaceFileRef.current?.click();
  };

  const handleTapBpm = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 3000);
    recent.push(now);
    tapTimesRef.current = recent.slice(-6);
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) {
        sum += recent[i] - recent[i - 1];
      }
      const avgMs = sum / (recent.length - 1);
      const bpm = Math.max(60, Math.min(190, Math.round(60000 / avgMs)));
      onChangeSettings({ bpm });
    }
  };

  return (
    <aside className="panel panel-right" aria-label={t.panelAria}>
      <div className="inspector-tabs" role="tablist" aria-label={t.tabsAria}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'templates'}
          className={activeTab === 'templates' ? 'is-active' : ''}
          onClick={() => setActiveTab('templates')}
        >
          {t.tabTemplates}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'layers'}
          className={activeTab === 'layers' ? 'is-active' : ''}
          onClick={() => setActiveTab('layers')}
        >
          {t.tabLayers(layers.length)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'style'}
          className={activeTab === 'style' ? 'is-active' : ''}
          onClick={() => setActiveTab('style')}
        >
          {t.tabStyle}
        </button>
      </div>

      <div className="inspector-body">
        {activeTab === 'templates' && (
          <div className="panel-section">
            <div className="section-head">
              <h2>{t.chooseTemplateTitle}</h2>
            </div>

            <div className="segmented-control" role="group" aria-label={t.filterAria}>
              <button
                type="button"
                className={templateFilter === 'all' ? 'is-active' : ''}
                onClick={() => setTemplateFilter('all')}
              >
                {t.filterAll(MOTION_TEMPLATES.length)}
              </button>
              <button
                type="button"
                className={templateFilter === 'coding' ? 'is-active' : ''}
                onClick={() => setTemplateFilter('coding')}
              >
                {t.filterCoding(MOTION_TEMPLATES.filter((tm) => tm.category === 'coding').length)}
              </button>
              <button
                type="button"
                className={templateFilter === 'kinetic' ? 'is-active' : ''}
                onClick={() => setTemplateFilter('kinetic')}
              >
                {t.filterKinetic(MOTION_TEMPLATES.filter((tm) => tm.category === 'kinetic').length)}
              </button>
            </div>

            <div className="template-list">
              {MOTION_TEMPLATES.filter((tm) => templateFilter === 'all' || tm.category === templateFilter).map((tpl) => {
                const isActive = settings.templateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className={`template-card ${isActive ? 'is-active' : ''}`}
                    onClick={() => onApplyTemplate(tpl)}
                  >
                    <div className="template-top">
                      <span className="template-name">{tpl.name}</span>
                      <span className="template-tag">{tpl.tag}</span>
                    </div>
                    <span className="template-desc">
                      {getTemplateDescription(tpl.id, tpl.description, lang)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'layers' && (
          <>
            <div className="panel-section">
              <input
                ref={addImageRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onAddMediaLayer(file);
                  e.target.value = '';
                }}
              />
              <input
                ref={addVideoRef}
                type="file"
                accept="video/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onAddMediaLayer(file);
                  e.target.value = '';
                }}
              />
              <input
                ref={replaceFileRef}
                type="file"
                accept="image/*,video/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file && replaceTargetRef.current) {
                    onReplaceLayerAsset(replaceTargetRef.current, file);
                  }
                  e.target.value = '';
                }}
              />

              <div
                className={`asset-dropzone ${isDropZoneHover ? 'is-hover' : ''}`}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('Files')) {
                    e.preventDefault();
                    setIsDropZoneHover(true);
                  }
                }}
                onDragLeave={() => setIsDropZoneHover(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDropZoneHover(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && (file.type.startsWith('image/') || file.type.startsWith('video/'))) {
                    onAddMediaLayer(file);
                  }
                }}
              >
                <ImageIcon size={18} />
                <span>{t.dropzonePrompt}</span>
                <div className="add-layer-row">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => addImageRef.current?.click()}
                  >
                    <PlusIcon size={12} />
                    <span>{t.addImage}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => addVideoRef.current?.click()}
                  >
                    <PlusIcon size={12} />
                    <span>{t.addVideo}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={onAddVisualizerLayer}
                  >
                    <PlusIcon size={12} />
                    <span>{t.addVisualizer}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="panel-section">
              <div className="section-head">
                <h2>{t.layerOrderTitle}</h2>
              </div>

              <div className="layer-list" role="list">
                {displayLayers.map((layer, dispIdx) => {
                  const isSelected = layer.id === selectedLayerId;
                  const isDropTarget = dragLayerId === layer.id;
                  const isMedia = layer.type === 'image' || layer.type === 'video';
                  const isBg = layer.type === 'background';
                  const supportsAsset = isMedia || isBg;
                  const isDeletable = isMedia || layer.type === 'visualizer';

                  return (
                    <div
                      key={layer.id}
                      role="listitem"
                      className={`layer-card ${isSelected ? 'is-selected' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
                      onDragOver={(e) => {
                        if (supportsAsset && e.dataTransfer.types.includes('Files')) {
                          e.preventDefault();
                          setDragLayerId(layer.id);
                        }
                      }}
                      onDragLeave={() => setDragLayerId(null)}
                      onDrop={(e) => {
                        if (!supportsAsset) return;
                        e.preventDefault();
                        setDragLayerId(null);
                        const file = e.dataTransfer.files?.[0];
                        if (file && (file.type.startsWith('image/') || file.type.startsWith('video/'))) {
                          onReplaceLayerAsset(layer.id, file);
                        }
                      }}
                    >
                      <div className="layer-row">
                        <button
                          type="button"
                          className="btn-layer-vis"
                          aria-label={layer.visible ? t.hideLayerAria(layer.name) : t.showLayerAria(layer.name)}
                          onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                        >
                          {layer.visible ? <EyeIcon size={14} /> : <EyeOffIcon size={14} />}
                        </button>

                        <button
                          type="button"
                          className="layer-select-btn"
                          onClick={() => onSelectLayer(layer.id)}
                        >
                          {((layer.type === 'image' || (isBg && layer.bgMediaType !== 'video')) && layer.assetSrc) && (
                            <img src={layer.assetSrc} alt="" className="layer-thumb" />
                          )}
                          {(layer.type === 'video' || (isBg && layer.bgMediaType === 'video')) && (
                            <span className="layer-badge-mini">MP4</span>
                          )}
                          {layer.type === 'visualizer' && (
                            <span className="layer-badge-mini">EQ</span>
                          )}
                          <span className="layer-meta">
                            <span className="layer-name">{layer.name}</span>
                            <span className="layer-type">
                              {isBg
                                ? layer.assetSrc
                                  ? `BG ${layer.bgMediaType === 'video' ? 'VIDEO' : isGifAsset(layer.assetName || layer.assetSrc) ? 'GIF' : t.bgPhoto} · ${layer.assetName || 'Custom'}`
                                  : t.bgSolid
                                : isMedia
                                  ? `${isGifAsset(layer.assetName || layer.assetSrc) ? 'GIF · ' : ''}${
                                      layer.startTime !== undefined || layer.endTime !== undefined
                                        ? `${formatTime(layer.startTime ?? clipStart)}-${formatTime(layer.endTime ?? clipEnd)}`
                                        : layer.assetName || `${layer.type.toUpperCase()} Asset`
                                    }`
                                  : layer.type === 'visualizer'
                                    ? (layer.visualizerStyle ?? 'bars').toUpperCase()
                                    : layer.type.toUpperCase()}
                            </span>
                          </span>
                        </button>

                        <div className="layer-actions">
                          <button
                            type="button"
                            className="btn-mini-icon"
                            aria-label={t.moveUpAria(layer.name)}
                            disabled={dispIdx === 0}
                            onClick={() => onMoveLayer(layer.id, 'up')}
                          >
                            <ArrowUpIcon size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-mini-icon"
                            aria-label={t.moveDownAria(layer.name)}
                            disabled={dispIdx === displayLayers.length - 1}
                            onClick={() => onMoveLayer(layer.id, 'down')}
                          >
                            <ArrowDownIcon size={13} />
                          </button>
                          {isDeletable && (
                            <button
                              type="button"
                              className="btn-mini-icon danger"
                              aria-label={t.deleteLayerAria(layer.name)}
                              onClick={() => onDeleteLayer(layer.id)}
                            >
                              <TrashIcon size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      {supportsAsset && (
                        <div className="layer-asset-bar">
                          <button
                            type="button"
                            className="btn-replace-asset"
                            onClick={() => triggerReplaceAsset(layer.id)}
                          >
                            <UploadIcon size={12} />
                            <span>
                              {isBg
                                ? layer.assetSrc
                                  ? t.replaceBg
                                  : t.setBg
                                : t.replaceAsset}
                            </span>
                          </button>
                          {isBg && layer.assetSrc && (
                            <button
                              type="button"
                              className="btn-tool-chip"
                              onClick={() => onClearLayerAsset(layer.id)}
                            >
                              {t.removeBg}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {selectedLayer && (
              <div className="panel-section">
                <div className="section-head">
                  <h2>{t.transformTitle(selectedLayer.name)}</h2>
                </div>

                <div className="slider-stack">
                  {selectedLayer.type === 'background' && (
                    <div className="layer-subcard">
                      <div className="layer-subcard-head">
                        <span>{t.bgMediaTitle}</span>
                        {selectedLayer.assetSrc && (
                          <button
                            type="button"
                            className="btn-tool-chip"
                            onClick={() => onClearLayerAsset(selectedLayer.id)}
                          >
                            {t.useSolidColor}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn-surface"
                        onClick={() => triggerReplaceAsset(selectedLayer.id)}
                      >
                        <UploadIcon size={14} />
                        <span>
                          {selectedLayer.assetName
                            ? selectedLayer.assetName
                            : t.pickBgMedia}
                        </span>
                      </button>

                      {selectedLayer.assetSrc && (
                        <>
                          <label className="slider-row">
                            <span>{t.bgBlur(selectedLayer.videoBlur ?? 0)}</span>
                            <input
                              type="range"
                              min={0}
                              max={16}
                              step={1}
                              value={selectedLayer.videoBlur ?? 0}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  videoBlur: parseInt(e.target.value, 10),
                                })
                              }
                            />
                          </label>
                          <label className="slider-row">
                            <span>{t.bgDim(Math.round((selectedLayer.videoDim ?? 0.36) * 100))}</span>
                            <input
                              type="range"
                              min={0}
                              max={0.9}
                              step={0.05}
                              value={selectedLayer.videoDim ?? 0.36}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  videoDim: parseFloat(e.target.value),
                                })
                              }
                            />
                          </label>
                          <label className="slider-row">
                            <span>{t.bgZoom(Math.round((selectedLayer.cropZoom ?? 1) * 100))}</span>
                            <input
                              type="range"
                              min={1}
                              max={3}
                              step={0.05}
                              value={selectedLayer.cropZoom ?? 1}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  cropZoom: parseFloat(e.target.value),
                                })
                              }
                            />
                          </label>
                          <label className="slider-row">
                            <span>{t.cropX(Math.round((selectedLayer.cropX ?? 0) * 100))}</span>
                            <input
                              type="range"
                              min={-1}
                              max={1}
                              step={0.02}
                              value={selectedLayer.cropX ?? 0}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  cropX: parseFloat(e.target.value),
                                })
                              }
                            />
                          </label>
                          <label className="slider-row">
                            <span>{t.cropY(Math.round((selectedLayer.cropY ?? 0) * 100))}</span>
                            <input
                              type="range"
                              min={-1}
                              max={1}
                              step={0.02}
                              value={selectedLayer.cropY ?? 0}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, {
                                  cropY: parseFloat(e.target.value),
                                })
                              }
                            />
                          </label>
                          {(selectedLayer.bgMediaType === 'video' ||
                            isGifAsset(selectedLayer.assetName || selectedLayer.assetSrc)) && (
                            <label className="slider-row">
                              <span>{t.bgSpeed((selectedLayer.playbackSpeed ?? 1).toFixed(2))}</span>
                              <input
                                type="range"
                                min={0.25}
                                max={2.5}
                                step={0.05}
                                value={selectedLayer.playbackSpeed ?? 1}
                                onChange={(e) =>
                                  onUpdateLayer(selectedLayer.id, {
                                    playbackSpeed: parseFloat(e.target.value),
                                  })
                                }
                              />
                            </label>
                          )}
                          <label className="toggle-row">
                            <input
                              type="checkbox"
                              checked={selectedLayer.beatReact}
                              onChange={(e) =>
                                onUpdateLayer(selectedLayer.id, { beatReact: e.target.checked })
                              }
                            />
                            <span>{t.bgBeatReact}</span>
                          </label>
                        </>
                      )}
                    </div>
                  )}

                  {(selectedLayer.type === 'image' || selectedLayer.type === 'video') && (
                    <>
                      <div className="field-group">
                        <label htmlFor="layer-zoom-mode" className="field-label">{t.zoomAnimLabel}</label>
                        <select
                          id="layer-zoom-mode"
                          value={selectedLayer.zoomMode ?? 'beat-pump'}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { zoomMode: e.target.value as ImageZoomMode })
                          }
                        >
                          {ZOOM_MODE_IDS.map((zmId) => (
                            <option key={zmId} value={zmId}>{t.zoomModes[zmId]}</option>
                          ))}
                        </select>
                      </div>

                      {/* Crop & Inner Zoom Controls */}
                      <div className="layer-subcard">
                        <div className="layer-subcard-head">
                          <span>{t.cropCardTitle}</span>
                          {((selectedLayer.cropRatio && selectedLayer.cropRatio !== 'original') ||
                            (selectedLayer.cropZoom ?? 1) > 1.01 ||
                            Math.abs(selectedLayer.cropX ?? 0) > 0.01 ||
                            Math.abs(selectedLayer.cropY ?? 0) > 0.01) && (
                            <button
                              type="button"
                              className="btn-tool-chip"
                              onClick={() =>
                                onUpdateLayer(selectedLayer.id, {
                                  cropRatio: 'original',
                                  cropZoom: 1,
                                  cropX: 0,
                                  cropY: 0,
                                })
                              }
                            >
                              {t.resetCrop}
                            </button>
                          )}
                        </div>

                        <div className="field-group">
                          <label htmlFor="layer-crop-ratio" className="field-label">{t.cropRatioLabel}</label>
                          <select
                            id="layer-crop-ratio"
                            value={selectedLayer.cropRatio ?? 'original'}
                            onChange={(e) =>
                              onUpdateLayer(selectedLayer.id, {
                                cropRatio: e.target.value as MediaCropRatio,
                              })
                            }
                          >
                            {CROP_RATIO_IDS.map((crId) => (
                              <option key={crId} value={crId}>{t.cropRatios[crId]}</option>
                            ))}
                          </select>
                        </div>

                        <label className="slider-row">
                          <span>{t.innerZoom(Math.round((selectedLayer.cropZoom ?? 1) * 100))}</span>
                          <input
                            type="range"
                            min={1}
                            max={3}
                            step={0.05}
                            value={selectedLayer.cropZoom ?? 1}
                            onChange={(e) =>
                              onUpdateLayer(selectedLayer.id, { cropZoom: parseFloat(e.target.value) })
                            }
                          />
                        </label>

                        {((selectedLayer.cropZoom ?? 1) > 1.01 ||
                          (selectedLayer.cropRatio && selectedLayer.cropRatio !== 'original')) && (
                          <>
                            <label className="slider-row">
                              <span>{t.cropX(Math.round((selectedLayer.cropX ?? 0) * 100))}</span>
                              <input
                                type="range"
                                min={-1}
                                max={1}
                                step={0.02}
                                value={selectedLayer.cropX ?? 0}
                                onChange={(e) =>
                                  onUpdateLayer(selectedLayer.id, { cropX: parseFloat(e.target.value) })
                                }
                              />
                            </label>
                            <label className="slider-row">
                              <span>{t.cropY(Math.round((selectedLayer.cropY ?? 0) * 100))}</span>
                              <input
                                type="range"
                                min={-1}
                                max={1}
                                step={0.02}
                                value={selectedLayer.cropY ?? 0}
                                onChange={(e) =>
                                  onUpdateLayer(selectedLayer.id, { cropY: parseFloat(e.target.value) })
                                }
                              />
                            </label>
                          </>
                        )}
                      </div>
                    </>
                  )}

                  {(selectedLayer.type === 'image' ||
                    selectedLayer.type === 'video' ||
                    selectedLayer.type === 'visualizer') && (
                    <div className="layer-subcard">
                      <div className="layer-subcard-head">
                        <span>{t.durationCardTitle}</span>
                        {(selectedLayer.startTime !== undefined || selectedLayer.endTime !== undefined) && (
                          <button
                            type="button"
                            className="btn-tool-chip"
                            onClick={() =>
                              onUpdateLayer(selectedLayer.id, {
                                startTime: undefined,
                                endTime: undefined,
                              })
                            }
                          >
                            {t.fullVideo}
                          </button>
                        )}
                      </div>

                      <div className="duration-inputs-grid">
                        <label className="duration-field">
                          <span>{t.startSec}</span>
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            max={duration}
                            placeholder={clipStart.toFixed(1)}
                            value={selectedLayer.startTime ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                onUpdateLayer(selectedLayer.id, { startTime: undefined });
                                return;
                              }
                              const v = Math.max(0, parseFloat(raw));
                              if (!Number.isNaN(v)) {
                                onUpdateLayer(selectedLayer.id, { startTime: Number(v.toFixed(2)) });
                              }
                            }}
                          />
                        </label>
                        <label className="duration-field">
                          <span>{t.endSec}</span>
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            max={duration}
                            placeholder={clipEnd.toFixed(1)}
                            value={selectedLayer.endTime ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                onUpdateLayer(selectedLayer.id, { endTime: undefined });
                                return;
                              }
                              const v = Math.max(0, parseFloat(raw));
                              if (!Number.isNaN(v)) {
                                onUpdateLayer(selectedLayer.id, { endTime: Number(v.toFixed(2)) });
                              }
                            }}
                          />
                        </label>
                      </div>

                      <div className="lrc-tools-bar">
                        <button
                          type="button"
                          className="btn-tool-chip is-highlight"
                          onClick={() =>
                            onUpdateLayer(selectedLayer.id, {
                              startTime: Number(currentTime.toFixed(2)),
                            })
                          }
                        >
                          {t.startHere(formatTime(currentTime))}
                        </button>
                        <button
                          type="button"
                          className="btn-tool-chip is-highlight"
                          onClick={() =>
                            onUpdateLayer(selectedLayer.id, {
                              endTime: Number(currentTime.toFixed(2)),
                            })
                          }
                        >
                          {t.endHere}
                        </button>
                      </div>

                      {(selectedLayer.type === 'video' ||
                        isGifAsset(selectedLayer.assetName || selectedLayer.assetSrc)) && (
                        <label className="slider-row">
                          <span>{t.playbackSpeed((selectedLayer.playbackSpeed ?? 1).toFixed(2))}</span>
                          <input
                            type="range"
                            min={0.25}
                            max={2.5}
                            step={0.05}
                            value={selectedLayer.playbackSpeed ?? 1}
                            onChange={(e) =>
                              onUpdateLayer(selectedLayer.id, {
                                playbackSpeed: parseFloat(e.target.value),
                              })
                            }
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {selectedLayer.type === 'visualizer' && (
                    <div className="field-group">
                      <label htmlFor="vis-style" className="field-label">{t.visStyleLabel}</label>
                      <select
                        id="vis-style"
                        value={selectedLayer.visualizerStyle ?? 'bars'}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, { visualizerStyle: e.target.value as VisualizerStyle })
                        }
                      >
                        {VIS_STYLES.map((vs) => (
                          <option key={vs.id} value={vs.id}>{vs.label}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {selectedLayer.type === 'video' && (
                    <>
                      <label className="slider-row">
                        <span>{t.videoBlur(selectedLayer.videoBlur ?? 0)}</span>
                        <input
                          type="range"
                          min={0}
                          max={16}
                          step={1}
                          value={selectedLayer.videoBlur ?? 0}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { videoBlur: parseInt(e.target.value, 10) })
                          }
                        />
                      </label>
                      <label className="slider-row">
                        <span>{t.videoDim(Math.round((selectedLayer.videoDim ?? 0.35) * 100))}</span>
                        <input
                          type="range"
                          min={0}
                          max={0.85}
                          step={0.05}
                          value={selectedLayer.videoDim ?? 0.35}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { videoDim: parseFloat(e.target.value) })
                          }
                        />
                      </label>
                    </>
                  )}

                  <label className="slider-row">
                    <span>{t.opacity(Math.round(selectedLayer.opacity * 100))}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={selectedLayer.opacity}
                      onChange={(e) =>
                        onUpdateLayer(selectedLayer.id, { opacity: parseFloat(e.target.value) })
                      }
                    />
                  </label>

                  {selectedLayer.type !== 'background' && selectedLayer.type !== 'hud' && (
                    <>
                      <label className="slider-row">
                        <span>{t.posX(Math.round(selectedLayer.x * 100))}</span>
                        <input
                          type="range"
                          min={-0.5}
                          max={0.5}
                          step={0.01}
                          value={selectedLayer.x}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { x: parseFloat(e.target.value) })
                          }
                        />
                      </label>

                      <label className="slider-row">
                        <span>{t.posY(Math.round(selectedLayer.y * 100))}</span>
                        <input
                          type="range"
                          min={-0.5}
                          max={0.5}
                          step={0.01}
                          value={selectedLayer.y}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { y: parseFloat(e.target.value) })
                          }
                        />
                      </label>

                      <label className="slider-row">
                        <span>{t.scale(Math.round(selectedLayer.scale * 100))}</span>
                        <input
                          type="range"
                          min={0.25}
                          max={2.2}
                          step={0.05}
                          value={selectedLayer.scale}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { scale: parseFloat(e.target.value) })
                          }
                        />
                      </label>

                      <label className="slider-row">
                        <span>{t.rotation(selectedLayer.rotation)}</span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          step={1}
                          value={selectedLayer.rotation}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { rotation: parseInt(e.target.value, 10) })
                          }
                        />
                      </label>

                      <label className="toggle-row">
                        <input
                          type="checkbox"
                          checked={selectedLayer.beatReact}
                          onChange={(e) =>
                            onUpdateLayer(selectedLayer.id, { beatReact: e.target.checked })
                          }
                        />
                        <span>{t.beatReact}</span>
                      </label>

                      {selectedLayer.type === 'image' && (
                        <label className="toggle-row">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedLayer.polaroidFrame)}
                            onChange={(e) =>
                              onUpdateLayer(selectedLayer.id, { polaroidFrame: e.target.checked })
                            }
                          />
                          <span>{t.polaroidFrame}</span>
                        </label>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'style' && (
          <>
            <div className="panel-section">
              <div className="section-head">
                <h2>{t.postFxTitle}</h2>
              </div>

              <div className="slider-stack">
                <label className="slider-row">
                  <span>Film Grain ({Math.round(settings.fx.grain * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.fx.grain}
                    onChange={(e) => onChangeFx({ grain: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="slider-row">
                  <span>RGB Chromatic Split ({Math.round(settings.fx.rgbSplit * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.fx.rgbSplit}
                    onChange={(e) => onChangeFx({ rgbSplit: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="slider-row">
                  <span>Soft Bloom ({Math.round(settings.fx.bloom * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.fx.bloom}
                    onChange={(e) => onChangeFx({ bloom: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="slider-row">
                  <span>CRT Scanlines ({Math.round(settings.fx.scanlines * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.fx.scanlines}
                    onChange={(e) => onChangeFx({ scanlines: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="slider-row">
                  <span>Vignette ({Math.round(settings.fx.vignette * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.fx.vignette}
                    onChange={(e) => onChangeFx({ vignette: parseFloat(e.target.value) })}
                  />
                </label>
              </div>
            </div>

            <div className="panel-section">
              <div className="section-head">
                <h2>{t.cameraBeatTitle}</h2>
                {settings.beatMode === 'bpm' && (
                  <button type="button" className="btn-ghost" onClick={handleTapBpm}>
                    Tap BPM
                  </button>
                )}
              </div>

              <span className="field-label">{t.cameraTrackingLabel}</span>
              <div className="segmented-control segmented-2" role="group" aria-label={t.cameraAria}>
                {(
                  [
                    { id: 'line', label: t.cameraLine },
                    { id: 'word', label: t.cameraWord },
                  ] as { id: CameraFollowMode; label: string }[]
                ).map((cm) => (
                  <button
                    key={cm.id}
                    type="button"
                    className={settings.cameraMode === cm.id ? 'is-active' : ''}
                    onClick={() => onChangeSettings({ cameraMode: cm.id })}
                  >
                    {cm.label}
                  </button>
                ))}
              </div>
              <p className="mode-caption">
                {settings.cameraMode === 'word' ? t.cameraWordCaption : t.cameraLineCaption}
              </p>

              <span className="field-label">{t.typingLabel}</span>
              <div className="segmented-control segmented-2" role="group" aria-label={t.typingAria}>
                {(
                  [
                    { id: 'flow', label: t.typingFlow },
                    { id: 'word', label: t.typingWord },
                  ] as { id: TypingAnimationMode; label: string }[]
                ).map((tm) => (
                  <button
                    key={tm.id}
                    type="button"
                    className={settings.typingMode === tm.id ? 'is-active' : ''}
                    onClick={() => onChangeSettings({ typingMode: tm.id })}
                  >
                    {tm.label}
                  </button>
                ))}
              </div>
              <p className="mode-caption">
                {settings.typingMode === 'word' ? t.typingWordCaption : t.typingFlowCaption}
              </p>

              <span className="field-label">{t.beatModeLabel}</span>
              <div className="segmented-control" role="group" aria-label={t.beatModeAria}>
                {(
                  [
                    { id: 'none', label: t.beatNone },
                    { id: 'audio', label: t.beatAudio },
                    { id: 'bpm', label: t.beatBpm },
                  ] as { id: BeatMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={settings.beatMode === m.id ? 'is-active' : ''}
                    onClick={() => onChangeSettings({ beatMode: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="slider-stack">
                {settings.beatMode === 'bpm' && (
                  <label className="slider-row">
                    <span>{t.tempoBeat(settings.bpm)}</span>
                    <input
                      type="range"
                      min={60}
                      max={190}
                      step={1}
                      value={settings.bpm}
                      onChange={(e) => onChangeSettings({ bpm: parseInt(e.target.value, 10) })}
                    />
                  </label>
                )}

                {settings.beatMode !== 'none' && (
                  <>
                    <label className="slider-row">
                      <span>{t.beatZoomStrength(Math.round(settings.beatZoomStrength * 100))}</span>
                      <input
                        type="range"
                        min={0}
                        max={2.0}
                        step={0.05}
                        value={settings.beatZoomStrength}
                        onChange={(e) => onChangeSettings({ beatZoomStrength: parseFloat(e.target.value) })}
                      />
                    </label>

                    <label className="slider-row">
                      <span>{t.bassSensitivity(Math.round(settings.audioReactivity * 100))}</span>
                      <input
                        type="range"
                        min={0}
                        max={1.8}
                        step={0.05}
                        value={settings.audioReactivity}
                        onChange={(e) => onChangeSettings({ audioReactivity: parseFloat(e.target.value) })}
                      />
                    </label>
                  </>
                )}
              </div>
            </div>

            <div className="panel-section">
              <div className="section-head">
                <h2>{t.metaTitle}</h2>
              </div>

              <div className="field-stack">
                <div className="field-group">
                  <label htmlFor="track-title" className="field-label">{t.songTitleLabel}</label>
                  <input
                    id="track-title"
                    type="text"
                    value={settings.title}
                    onChange={(e) => onChangeSettings({ title: e.target.value })}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="track-artist" className="field-label">{t.artistLabel}</label>
                  <input
                    id="track-artist"
                    type="text"
                    value={settings.artist}
                    onChange={(e) => onChangeSettings({ artist: e.target.value })}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="motion-preset" className="field-label">{t.engineLabel}</label>
                  <select
                    id="motion-preset"
                    value={settings.preset}
                    onChange={(e) => onChangeSettings({ preset: e.target.value as StylePresetId })}
                  >
                    {PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="lyric-font" className="field-label">{t.fontLabel}</label>
                  <select
                    id="lyric-font"
                    value={settings.font}
                    onChange={(e) => onChangeSettings({ font: e.target.value as LyricFontId })}
                  >
                    {FONTS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <span className="field-label">{t.paletteLabel}</span>
                  <div className="palette-grid">
                    {(Object.keys(PALETTES) as PaletteId[]).map((pid) => {
                      const pal = PALETTES[pid];
                      const active = settings.palette === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          className={`palette-chip ${active ? 'is-active' : ''}`}
                          onClick={() => onChangeSettings({ palette: pid })}
                        >
                          <span className="swatch" style={{ background: pal.accent }} />
                          <span>{pal.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="slider-row">
                  <span>{t.fontSizeLabel(Math.round(settings.fontSizeScale * 100))}</span>
                  <input
                    type="range"
                    min={0.7}
                    max={1.35}
                    step={0.05}
                    value={settings.fontSizeScale}
                    onChange={(e) => onChangeSettings({ fontSizeScale: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="slider-row">
                  <span>{t.cameraIntensityLabel(Math.round(settings.motionIntensity * 100))}</span>
                  <input
                    type="range"
                    min={0.2}
                    max={1.5}
                    step={0.05}
                    value={settings.motionIntensity}
                    onChange={(e) => onChangeSettings({ motionIntensity: parseFloat(e.target.value) })}
                  />
                </label>
              </div>

              <div className="toggle-stack">
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.motionBlur}
                    onChange={(e) => onChangeSettings({ motionBlur: e.target.checked })}
                  />
                  <span>Directional Motion Blur & Depth</span>
                </label>

                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.longShadow}
                    onChange={(e) => onChangeSettings({ longShadow: e.target.checked })}
                  />
                  <span>Long 3D Extruded Shadow</span>
                </label>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="panel-section export-section">
        <div className="export-opts-row">
          <select
            aria-label={t.exportResAria}
            value={settings.exportConfig.resolution}
            disabled={isExporting}
            onChange={(e) =>
              onChangeSettings({
                exportConfig: {
                  ...settings.exportConfig,
                  resolution: e.target.value as ExportResolution,
                },
              })
            }
          >
            <option value="1080p">1080p</option>
            <option value="720p">720p</option>
          </select>

          <select
            aria-label={t.exportFpsAria}
            value={settings.exportConfig.fps}
            disabled={isExporting}
            onChange={(e) =>
              onChangeSettings({
                exportConfig: {
                  ...settings.exportConfig,
                  fps: parseInt(e.target.value, 10) as ExportFps,
                },
              })
            }
          >
            <option value={60}>60 fps</option>
            <option value={30}>30 fps</option>
          </select>

          <select
            aria-label={t.exportFmtAria}
            value={settings.exportConfig.format}
            disabled={isExporting}
            onChange={(e) =>
              onChangeSettings({
                exportConfig: {
                  ...settings.exportConfig,
                  format: e.target.value as ExportFormat,
                },
              })
            }
          >
            <option value="mp4">MP4 (H.264)</option>
            <option value="mov">MOV (QuickTime)</option>
            <option value="mov-alpha">MOV Alpha (ProRes)</option>
            <option value="webm">WebM</option>
          </select>
        </div>

        <button
          type="button"
          className="btn-export"
          disabled={isExporting}
          onClick={onStartExport}
        >
          <RecordIcon size={15} />
          <span>
            {isExporting
              ? exportStatusText ?? t.recordingPct(Math.round(exportProgress * 100))
              : `Export ${
                  settings.exportConfig.format === 'mov-alpha'
                    ? 'MOV Alpha'
                    : settings.exportConfig.format === 'mov'
                      ? 'MOV'
                      : settings.exportConfig.format === 'webm'
                        ? 'WebM'
                        : 'MP4'
                } (${settings.exportConfig.resolution} ${settings.exportConfig.fps}fps)`}
          </span>
        </button>

        {isExporting && (
          <div className="export-progress-wrap" role="progressbar" aria-valuenow={Math.round(exportProgress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="export-progress-track">
              <div className="export-progress-fill" style={{ width: `${Math.max(2, Math.min(100, Math.round(exportProgress * 100)))}%` }} />
            </div>
            {serverRenderAvailable && onCancelExport && (
              <button type="button" className="btn-ghost export-cancel-btn" onClick={onCancelExport}>
                {lang === 'en' ? 'Cancel' : 'Batal'}
              </button>
            )}
          </div>
        )}

        {exportError && (
          <p className="export-error" role="alert">
            {exportError}
          </p>
        )}

        {exportUrl && !isExporting && (
          <a
            href={exportUrl}
            download={`${settings.title.toLowerCase().replace(/\s+/g, '-') || 'lyric-motion'}.${exportExt}`}
            className="btn-download"
          >
            {t.downloadVideo(exportExt, exportHasAudio)}
          </a>
        )}
      </div>
    </aside>
  );
};
