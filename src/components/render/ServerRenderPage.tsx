import React, { useEffect, useState } from 'react';
import { decodeAnimatedGif, DecodedGif, isGifAsset } from '../../engine/gifDecoder';
import { createDeterministicAudioTimeline } from '../../engine/offlineAudioAnalyzer';
import { renderFrame } from '../../engine/renderer';
import { LayerItem, LyricLine, ProjectSettings } from '../../types';

interface ServerRenderPayload {
  settings: ProjectSettings;
  lyrics: LyricLine[];
  layers: LayerItem[];
  clipStart: number;
  clipEnd: number;
  clipDuration: number;
  duration: number;
  dimensions: { width: number; height: number };
  fps: number;
  format: 'mp4' | 'mov' | 'mov-alpha';
  audioUrl: string | null;
  assetUrls: Record<string, string>;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') await img.decode();
      } catch {
        // Ignore decode rejection if already loaded
      }
      resolve(img);
    };
    img.onerror = () => resolve(img);
    img.src = src;
  });
}

function loadVideoElement(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.crossOrigin = 'anonymous';
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    const done = () => resolve(vid);
    vid.addEventListener('loadeddata', done, { once: true });
    vid.addEventListener('error', done, { once: true });
    vid.src = src;
    vid.load();
  });
}

function seekVideoDeterministic(video: HTMLVideoElement, targetSec: number): Promise<void> {
  if (!video || !Number.isFinite(video.duration) || video.duration <= 0) {
    return Promise.resolve();
  }
  const dur = video.duration;
  const wrapped = ((targetSec % dur) + dur) % dur;
  if (Math.abs(video.currentTime - wrapped) < 0.008 && video.readyState >= 2) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish, { once: true });
    video.currentTime = wrapped;
    window.setTimeout(finish, 400);
  });
}

export const ServerRenderPage: React.FC = () => {
  const [status, setStatus] = useState('Initializing deterministic server renderer...');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const jobId = params.get('jobId') || '';
    const token = params.get('token') || '';

    if (!jobId || !token) {
      setStatus('Missing jobId or token.');
      return;
    }

    const reportError = async (errMsg: string) => {
      setStatus(`Error: ${errMsg}`);
      try {
        await fetch(`/__internal/render/${encodeURIComponent(jobId)}/error?token=${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ error: errMsg }),
        });
      } catch {
        // Ignore network error during teardown
      }
    };

    const run = async () => {
      try {
        const payloadRes = await fetch(
          `/__internal/render/${encodeURIComponent(jobId)}/payload?token=${encodeURIComponent(token)}`
        );
        if (!payloadRes.ok) {
          throw new Error(`Failed to fetch render payload (${payloadRes.status})`);
        }
        const payload = (await payloadRes.json()) as ServerRenderPayload;

        // Wait for web fonts to be ready before drawing text
        setStatus('Loading fonts...');
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
          const fontFamilies = [
            payload.settings.font,
            'Plus Jakarta Sans',
            'JetBrains Mono',
          ].filter(Boolean);
          await Promise.all(
            fontFamilies.map((f) => document.fonts.load(`700 48px "${f}"`).catch(() => []))
          );
        }

        // Rebind layer assetSrc to internal asset URLs when uploaded to server
        const resolvedLayers: LayerItem[] = payload.layers.map((layer) => {
          const mappedUrl = payload.assetUrls[layer.id];
          if (mappedUrl) {
            return { ...layer, assetSrc: mappedUrl };
          }
          return layer;
        });

        // Preload all images, GIFs, and videos
        setStatus('Preloading images, GIFs, and videos...');
        const imageCache = new Map<string, HTMLImageElement>();
        const gifCache = new Map<string, DecodedGif>();
        const videoCache = new Map<string, HTMLVideoElement>();
        const videoLayers: LayerItem[] = [];

        for (const layer of resolvedLayers) {
          if (!layer.visible || !layer.assetSrc) continue;
          const isBgImg = layer.type === 'background' && layer.bgMediaType !== 'video';
          const isBgVid = layer.type === 'background' && layer.bgMediaType === 'video';

          if (layer.type === 'image' || isBgImg) {
            if (!imageCache.has(layer.assetSrc)) {
              const img = await loadImageElement(layer.assetSrc);
              imageCache.set(layer.assetSrc, img);
            }
            if (isGifAsset(layer.assetName || layer.assetSrc) && !gifCache.has(layer.assetSrc)) {
              const decoded = await decodeAnimatedGif(layer.assetSrc).catch(() => null);
              if (decoded) gifCache.set(layer.assetSrc, decoded);
            }
          }

          if (layer.type === 'video' || isBgVid) {
            videoLayers.push(layer);
            if (!videoCache.has(layer.assetSrc)) {
              const vid = await loadVideoElement(layer.assetSrc);
              videoCache.set(layer.assetSrc, vid);
            }
          }
        }

        // Precompute deterministic audio metrics timeline
        setStatus('Analyzing audio...');
        const audioTimeline = await createDeterministicAudioTimeline(
          payload.audioUrl,
          payload.clipStart,
          payload.clipEnd,
          payload.fps,
          payload.settings.bpm,
          payload.settings.beatMode
        );

        const { width, height } = payload.dimensions;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
        if (!ctx) {
          throw new Error('Failed to create 2D canvas context');
        }

        const totalFrames = Math.max(1, Math.round(payload.clipDuration * payload.fps));
        const frameEndpoint = `/__internal/render/${encodeURIComponent(jobId)}/frame?token=${encodeURIComponent(token)}`;
        let pendingUpload: Promise<void> | null = null;

        for (let i = 0; i < totalFrames; i++) {
          const t = payload.clipStart + i / payload.fps;

          // Deterministically seek any visible video layers for this exact timestamp
          for (const vLayer of videoLayers) {
            const vid = vLayer.assetSrc ? videoCache.get(vLayer.assetSrc) : undefined;
            if (!vid) continue;
            const inWindow =
              (vLayer.startTime === undefined || t >= vLayer.startTime) &&
              (vLayer.endTime === undefined || t <= vLayer.endTime);
            if (!inWindow) continue;
            const speed = Math.max(0.25, Math.min(2.5, vLayer.playbackSpeed ?? 1));
            const layerStart = vLayer.startTime ?? payload.clipStart;
            const targetVidTime = Math.max(0, (t - layerStart) * speed);
            await seekVideoDeterministic(vid, targetVidTime);
          }

          ctx.clearRect(0, 0, width, height);
          const metrics = audioTimeline.sampleAtFrame(i, t);

          renderFrame({
            ctx,
            width,
            height,
            time: t,
            duration: payload.duration,
            lyrics: payload.lyrics,
            layers: resolvedLayers,
            settings: payload.settings,
            metrics,
            imageCache,
            gifCache,
            videoCache,
            selectedLayerId: null,
            isExporting: true,
          });

          const rgba = new Uint8Array(ctx.getImageData(0, 0, width, height).data);
          // Wait for previous frame's upload before dispatching the next so Chromium & FFmpeg run in parallel
          if (pendingUpload) {
            await pendingUpload;
          }
          pendingUpload = fetch(frameEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-frame-index': String(i),
            },
            body: rgba,
          }).then((res) => {
            if (!res.ok) {
              throw new Error(`Frame ${i} upload failed (${res.status})`);
            }
          });

          if (i % 15 === 0) {
            setStatus(`Rendered ${i + 1} / ${totalFrames}`);
          }
        }

        if (pendingUpload) {
          await pendingUpload;
        }

        const completeRes = await fetch(
          `/__internal/render/${encodeURIComponent(jobId)}/complete?token=${encodeURIComponent(token)}`,
          { method: 'POST' }
        );
        if (!completeRes.ok) {
          throw new Error('Failed to finalize render stream.');
        }
        setStatus(`Completed ${totalFrames} frames.`);
      } catch (err) {
        await reportError(err instanceof Error ? err.message : 'Deterministic render error');
      }
    };

    void run();
  }, []);

  return (
    <div style={{ padding: 24, fontFamily: 'monospace', color: '#f5f4f0', background: '#08080b', minHeight: '100vh' }}>
      <strong>KINETIC SERVER RENDER WORKER</strong>
      <p>{status}</p>
    </div>
  );
};
