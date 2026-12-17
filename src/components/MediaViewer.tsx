/**
 * Media, PDF, Audio, Video, and Binary File Viewer Router for Monarch IDE.
 *
 * Delegates Blob/Object URL creation and browser downloads to `mediaBlobManager`
 * (`src/services/MediaBlobManager.ts`) and delegates interactive Image/SVG rendering
 * to `ImageViewerPane` (`src/components/ImageViewerPane.tsx`).
 *
 * Handles:
 * - PDF documents via Chrome's built-in PDFium viewer (Blob URL inside an iframe)
 * - Audio files via native HTML5 <audio> controls with codec-error fallback
 * - Video files via <video> playback controls with mm:ss timestamps & unsupported-codec fallback
 * - Images (raster + SVG) via ImageViewerPane
 * - Safe read-only fallback card for non-text binary files (archives, Office docs, binaries)
 *
 * Official Documentation:
 * - URL.createObjectURL: https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static
 * - HTMLMediaElement (<audio>/<video>): https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement
 * - Blob API: https://developer.mozilla.org/en-US/docs/Web/API/Blob
 */

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { CloudFile } from '../types/ide';
import {
  Download,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Film,
  Code,
  FileText,
  Music,
  FileArchive,
  RotateCw,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { fileSystemService } from '../services/FileSystemService';
import { mediaBlobManager } from '../services/MediaBlobManager';
import { ImageViewerPane } from './ImageViewerPane';

interface MediaViewerProps {
  file: CloudFile;
  /** Optional handler to re-fetch a file from Clockie H2 explicitly requesting base64 */
  onRetryBase64?: () => void;
  /** Allows opening an unrecognized file as raw UTF-8 text if binary detection was only heuristic */
  canForceTextOpen?: boolean;
  onForceTextOpen?: () => void;
}

const SAMPLE_VIDEO_DURATION_SEC = 12.5;

export const MediaViewer: React.FC<MediaViewerProps> = ({
  file,
  onRetryBase64,
  canForceTextOpen = false,
  onForceTextOpen,
}) => {
  const ext = fileSystemService.getFileExtension(file.name);
  const resolvedMime = file.mimeType || fileSystemService.inferMimeType(file.name);
  const isPdf = fileSystemService.isPdfFile(file.name, resolvedMime);
  const isAudio = fileSystemService.isAudioFile(file.name, resolvedMime);
  const isVideo = fileSystemService.isVideoFile(file.name);
  const isImg = fileSystemService.isImageFile(file.name);
  const isSvg = ext === 'svg';
  const isGenericBinary = !isPdf && !isAudio && !isVideo && !isImg;
  const formattedSize = fileSystemService.formatFileSize(file.size);

  // Video & Audio playback state
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sampleFrameRef = useRef(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [mediaLoadError, setMediaLoadError] = useState(false);

  // Manage Blob Object URL lifecycle cleanly for PDF, Audio, and Video playback
  const mediaBlob = useMemo(() => {
    if (!isPdf && !isAudio && !isVideo) return null;
    if (file.binaryUrl && !file.binaryUrl.startsWith('data:')) {
      return null;
    }
    return mediaBlobManager.buildFileBlob(file, resolvedMime);
  }, [isPdf, isAudio, isVideo, file, resolvedMime]);

  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!mediaBlob) {
      setObjectUrl(null);
      return;
    }
    const createdUrl = URL.createObjectURL(mediaBlob);
    setObjectUrl(createdUrl);
    return () => {
      URL.revokeObjectURL(createdUrl);
    };
  }, [mediaBlob]);

  const effectiveMediaUrl =
    objectUrl || (file.binaryUrl && !file.binaryUrl.startsWith('data:') ? file.binaryUrl : null);

  // Reset media error & duration cleanly whenever the active media stream changes
  useEffect(() => {
    setMediaLoadError(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(effectiveMediaUrl ? 0 : SAMPLE_VIDEO_DURATION_SEC);
  }, [effectiveMediaUrl, file.id]);

  // Keep native <video> element synchronized with React playback controls
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = isMuted;
  }, [isMuted]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.playbackRate = playbackRate;
  }, [playbackRate]);

  const handleToggleVideoPlay = useCallback(() => {
    const vid = videoRef.current;
    if (vid && effectiveMediaUrl && !mediaLoadError) {
      if (vid.paused) {
        vid.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      } else {
        vid.pause();
        setIsPlaying(false);
      }
      return;
    }
    setIsPlaying(prev => !prev);
  }, [effectiveMediaUrl, mediaLoadError]);

  // Sample canvas animation when previewing a URL-less sample video file
  useEffect(() => {
    if (!isVideo || effectiveMediaUrl || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    let lastStateUpdate = performance.now();

    const renderCanvas = () => {
      if (!isPlaying) return;
      sampleFrameRef.current += 1;
      const t = sampleFrameRef.current * 0.03;
      const w = canvas.width;
      const h = canvas.height;

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 80 + Math.sin(t) * 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.lineTo(w / 2 + Math.cos(t * 1.5) * 120, h / 2 + Math.sin(t * 1.5) * 120);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 20px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Sample Video Preview', w / 2, h / 2 - 110);

      ctx.fillStyle = '#38bdf8';
      ctx.font = '14px monospace';
      ctx.fillText(file.name, w / 2, h / 2 + 120);

      const now = performance.now();
      if (now - lastStateUpdate > 500) {
        lastStateUpdate = now;
        setCurrentTime(c => (c >= SAMPLE_VIDEO_DURATION_SEC ? 0 : c + 0.5));
      }

      animationFrameId = requestAnimationFrame(renderCanvas);
    };

    if (isPlaying) {
      animationFrameId = requestAnimationFrame(renderCanvas);
    } else {
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#34d399';
      ctx.font = '16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`[ ${file.name} - Ready for Playback ]`, w / 2, h / 2 - 10);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px sans-serif';
      ctx.fillText('Click Play below to preview sample video', w / 2, h / 2 + 20);
    }

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [isVideo, effectiveMediaUrl, file.name, isPlaying]);

  const handleDownload = useCallback(() => {
    mediaBlobManager.triggerDownload(file, {
      isSvg,
      resolvedMime,
      existingBlob: mediaBlob,
    });
  }, [file, isSvg, resolvedMime, mediaBlob]);

  // 1. PDF Document Rendering (Chrome built-in viewer via Blob URL iframe)
  if (isPdf) {
    const hasDecodablePdf = Boolean(effectiveMediaUrl);
    return (
      <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#141416] select-auto">
        <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300 shrink-0 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-white truncate">{file.name}</span>
            <span className="px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-500/30 text-[10px] font-mono text-red-700 dark:text-red-300 shrink-0">
              pdf
            </span>
            {formattedSize && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 shrink-0">
                ({formattedSize})
              </span>
            )}
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10.5px] text-slate-600 dark:text-zinc-400 shrink-0">
              <Lock className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              Read-only viewer
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-slate-500 dark:text-zinc-400">
              Provider: <strong className="text-slate-900 dark:text-zinc-200">{file.cloudProvider}</strong>
            </span>
            {onRetryBase64 && (
              <button
                type="button"
                onClick={onRetryBase64}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 transition"
                title="Re-fetch PDF from bridge using Base64 encoding"
              >
                <RotateCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Reload</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium transition"
              title="Download PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 bg-slate-200 dark:bg-[#0c0c0e]">
          {hasDecodablePdf ? (
            <iframe
              key={effectiveMediaUrl}
              src={effectiveMediaUrl!}
              title={file.name}
              className="w-full h-full border-0 bg-white dark:bg-zinc-900"
            />
          ) : (
            <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-red-600 dark:text-red-400" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Unable to render PDF document
              </div>
              <p className="text-xs text-slate-600 dark:text-zinc-400 max-w-md">
                No valid PDF binary stream was received. Try reloading the file as Base64 or downloading it directly.
              </p>
              <div className="flex items-center gap-2 pt-1">
                {onRetryBase64 && (
                  <button
                    type="button"
                    onClick={onRetryBase64}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Reload as Base64</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. Audio Player Rendering
  if (isAudio) {
    return (
      <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#141416] select-auto">
        <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Music className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-white truncate">{file.name}</span>
            <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-500/30 text-[10px] font-mono text-blue-700 dark:text-blue-300 shrink-0">
              {ext || 'audio'}
            </span>
            {formattedSize && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 shrink-0">
                ({formattedSize})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-slate-500 dark:text-zinc-400">
              Provider: <strong className="text-slate-900 dark:text-zinc-200">{file.cloudProvider}</strong>
            </span>
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium transition"
              title="Download Audio File"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center p-6 bg-slate-100 dark:bg-[#0c0c0e]">
          <div className="max-w-lg w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xl p-6 space-y-5">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-emerald-500 flex items-center justify-center shadow-lg shrink-0">
                <Music className="w-7 h-7 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {file.name}
                </div>
                <div className="text-xs font-mono text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                  {file.path}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 flex items-center gap-2">
                  <span>{resolvedMime}</span>
                  {formattedSize && <span>• {formattedSize}</span>}
                </div>
              </div>
            </div>

            {effectiveMediaUrl && !mediaLoadError ? (
              <audio
                key={effectiveMediaUrl}
                controls
                src={effectiveMediaUrl}
                onError={() => setMediaLoadError(true)}
                className="w-full"
              />
            ) : (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {mediaLoadError
                    ? 'This audio format could not be played in this browser. Download the file to play it locally.'
                    : 'No playable audio data loaded.'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onRetryBase64 && (
                    <button
                      type="button"
                      onClick={onRetryBase64}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                    >
                      Reload Base64
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                  >
                    Download
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 3. Video File Rendering
  if (isVideo) {
    return (
      <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#141416] select-auto">
        <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300 shrink-0 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-white truncate">{file.name}</span>
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] normal-case font-mono text-emerald-700 dark:text-emerald-400 shrink-0">
              {ext}
            </span>
            {formattedSize && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 shrink-0">
                ({formattedSize})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-slate-500 dark:text-zinc-400 shrink-0">
            <span className="hidden sm:inline">
              Provider: <strong className="text-slate-900 dark:text-zinc-200">{file.cloudProvider}</strong>
            </span>
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 transition"
              title="Download Video"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center p-6 bg-slate-100 dark:bg-[#0c0c0e]">
          {mediaLoadError ? (
            <div className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xl p-6 text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-red-600 dark:text-red-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Unsupported video format
              </div>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                This browser could not decode {file.name} ({resolvedMime}). Try reloading as Base64 or downloading it to play locally.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                {onRetryBase64 && (
                  <button
                    type="button"
                    onClick={onRetryBase64}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Reload Base64</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="relative max-w-3xl w-full rounded-xl overflow-hidden border border-slate-300 dark:border-zinc-800 shadow-2xl bg-black">
              {effectiveMediaUrl ? (
                <video
                  ref={videoRef}
                  key={effectiveMediaUrl}
                  src={effectiveMediaUrl}
                  className="w-full aspect-video object-contain"
                  onClick={handleToggleVideoPlay}
                  onTimeUpdate={() => {
                    if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
                  }}
                  onLoadedMetadata={() => {
                    if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
                      setDuration(videoRef.current.duration);
                    }
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onError={() => setMediaLoadError(true)}
                />
              ) : (
                <canvas
                  ref={canvasRef}
                  width={800}
                  height={450}
                  className="w-full aspect-video object-contain"
                />
              )}

              {/* Video Controls Overlay */}
              <div className="p-3 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex items-center justify-between text-xs text-white">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleToggleVideoPlay}
                    className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold transition"
                    title={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-black" />}
                  </button>
                  <div className="font-mono text-xs text-zinc-300">
                    {mediaBlobManager.formatMediaTime(currentTime)} /{' '}
                    {mediaBlobManager.formatMediaTime(duration)}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="flex-1 mx-4">
                  <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 1}
                    step={0.1}
                    value={Math.min(currentTime, duration > 0 ? duration : 1)}
                    onChange={e => {
                      const nextTime = parseFloat(e.target.value);
                      setCurrentTime(nextTime);
                      if (videoRef.current) {
                        videoRef.current.currentTime = nextTime;
                      }
                    }}
                    className="w-full accent-emerald-500 cursor-pointer h-1.5 bg-zinc-700 rounded-lg"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsMuted(!isMuted)}
                    className="p-1.5 hover:bg-zinc-800 rounded text-zinc-300 transition"
                    title={isMuted ? 'Unmute' : 'Mute'}
                  >
                    {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <select
                    value={playbackRate}
                    onChange={e => setPlaybackRate(parseFloat(e.target.value))}
                    className="bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs rounded px-2 py-1"
                  >
                    <option value={0.5}>0.5x</option>
                    <option value={1}>1.0x</option>
                    <option value={1.5}>1.5x</option>
                    <option value={2}>2.0x</option>
                  </select>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 4. Generic Binary File Fallback Rendering
  if (isGenericBinary) {
    return (
      <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#141416] select-auto">
        <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileArchive className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-white truncate">{file.name}</span>
            {ext && (
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-mono text-blue-700 dark:text-blue-400 shrink-0">
                {ext}
              </span>
            )}
            {formattedSize && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 shrink-0">
                ({formattedSize})
              </span>
            )}
          </div>
          <div className="text-slate-500 dark:text-zinc-400 shrink-0">
            Provider: <strong className="text-slate-900 dark:text-zinc-200">{file.cloudProvider}</strong>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center p-6 bg-slate-100 dark:bg-[#0c0c0e]">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xl p-6 text-center space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-500/30 flex items-center justify-center">
              <FileArchive className="w-7 h-7 text-blue-600 dark:text-blue-400" />
            </div>

            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white break-all">
                {file.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                This file appears to be binary ({resolvedMime}) and cannot be displayed in the text editor.
              </p>
              {formattedSize && (
                <p className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                  Size: {formattedSize}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleDownload}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download File</span>
              </button>

              {canForceTextOpen && onForceTextOpen && (
                <button
                  type="button"
                  onClick={onForceTextOpen}
                  className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition"
                >
                  <Code className="w-3.5 h-3.5" />
                  <span>Open as Text Anyway</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 5. Image & SVG File Rendering
  return (
    <ImageViewerPane
      file={file}
      ext={ext}
      resolvedMime={resolvedMime}
      isSvg={isSvg}
      onDownload={handleDownload}
      onRetryBase64={onRetryBase64}
    />
  );
};
