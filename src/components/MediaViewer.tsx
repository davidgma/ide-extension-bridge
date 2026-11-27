/**
 * Media, PDF, Audio, and Binary File Viewer for Monarch IDE.
 * Handles:
 * - PDF documents via Chrome's built-in PDFium viewer (Blob URL inside an iframe)
 * - Audio files via native HTML5 <audio> controls backed by Blob object URLs
 * - Video files via <video> playback controls (and canvas fallback for URL-less samples)
 * - Images (raster + SVG with preview/source toggle, zoom, and transparency checkerboard)
 * - Safe read-only fallback card for non-text binary files (archives, Office docs, binaries)
 *
 * Official Documentation:
 * - URL.createObjectURL: https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static
 * - HTMLMediaElement (<audio>/<video>): https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement
 * - Blob API: https://developer.mozilla.org/en-US/docs/Web/API/Blob
 * - ResizeObserver API: https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
 * - Element.getBoundingClientRect: https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect
 * - HTMLImageElement.naturalWidth: https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/naturalWidth
 */

import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { CloudFile } from '../types/ide';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
  Grid,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Film,
  Image as ImageIcon,
  Code,
  FileText,
  Music,
  FileArchive,
  RotateCw,
  AlertTriangle,
  Lock,
  Maximize2,
  ArrowLeftRight,
  ArrowUpDown,
} from 'lucide-react';
import {
  getFileExtension,
  inferMimeType,
  isImageFile,
  isVideoFile,
  isAudioFile,
  isPdfFile,
  base64ToBlob,
  formatFileSize,
} from '../utils/fileSystem';

interface MediaViewerProps {
  file: CloudFile;
  /** Optional handler to re-fetch a file from Clockie H2 explicitly requesting base64 */
  onRetryBase64?: () => void;
  /** Allows opening an unrecognized file as raw UTF-8 text if binary detection was only heuristic */
  canForceTextOpen?: boolean;
  onForceTextOpen?: () => void;
}

/**
 * Resolves a Blob from a CloudFile's binaryUrl or content payload so object URLs stay valid
 * for Chrome's PDF viewer, <audio>, <video>, and browser downloads.
 */
function buildFileBlob(file: CloudFile, fallbackMime: string): Blob | null {
  const mime = fallbackMime || file.mimeType || inferMimeType(file.name) || 'application/octet-stream';

  if (file.binaryUrl) {
    if (file.binaryUrl.startsWith('data:')) {
      const fromDataUrl = base64ToBlob(file.binaryUrl, mime);
      if (fromDataUrl) return fromDataUrl;
    }
  }

  if (file.content) {
    if (file.encoding === 'base64' || file.isBinary || file.content.startsWith('data:')) {
      const fromBase64 = base64ToBlob(file.content, mime);
      if (fromBase64) return fromBase64;
    }

    // Fallback for raw %PDF- payloads if extension returned unencoded bytes as string
    if (isPdfFile(file.name, mime) && file.content.startsWith('%PDF-')) {
      const bytes = new Uint8Array(file.content.length);
      for (let i = 0; i < file.content.length; i++) {
        bytes[i] = file.content.charCodeAt(i) & 0xff;
      }
      return new Blob([bytes], { type: 'application/pdf' });
    }

    return new Blob([file.content], { type: mime });
  }

  return null;
}

type ImageFitMode = 'fit-screen' | 'fit-width' | 'fit-height' | 'actual' | 'manual';

const MIN_IMAGE_ZOOM = 0.05;
const MAX_IMAGE_ZOOM = 8;
const ZOOM_BUTTON_FACTOR = 1.25;
/** Outer viewport padding (p-6 => 48px) + card frame padding/border (p-4 + 2px => 34px) + 4px safety margin */
const IMAGE_FIT_INSET = 86;
/** Reserved scrollbar thickness when fitting one axis causes overflow along the perpendicular axis */
const SCROLLBAR_RESERVE = 18;

function clampZoom(value: number): number {
  return Math.min(MAX_IMAGE_ZOOM, Math.max(MIN_IMAGE_ZOOM, value));
}

/**
 * Extracts fallback intrinsic dimensions from an SVG's viewBox or width/height attributes
 * when the browser reports naturalWidth/naturalHeight as 0 (common for viewBox-only SVGs).
 */
function parseSvgDimensions(svgText: string): { width: number; height: number } | null {
  if (!svgText) return null;
  const svgTagMatch = svgText.match(/<svg\b[^>]*>/i);
  if (!svgTagMatch) return null;
  const tag = svgTagMatch[0];

  const viewBoxMatch = tag.match(/viewBox\s*=\s*["']\s*[-+]?[\d.]+\s+[-+]?[\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  if (viewBoxMatch) {
    const w = parseFloat(viewBoxMatch[1]);
    const h = parseFloat(viewBoxMatch[2]);
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  const widthMatch = tag.match(/\bwidth\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
  const heightMatch = tag.match(/\bheight\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
  if (widthMatch && heightMatch) {
    const w = parseFloat(widthMatch[1]);
    const h = parseFloat(heightMatch[1]);
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  return null;
}

/**
 * Computes the exact layout scale factor for sticky image fit modes using the outer
 * viewport box dimensions (offsetWidth/offsetHeight) to avoid ResizeObserver scrollbar loops.
 */
function computeImageFitZoom(
  mode: Exclude<ImageFitMode, 'manual'>,
  natural: { width: number; height: number },
  viewport: { width: number; height: number }
): number {
  if (mode === 'actual') return 1;

  const availW = Math.max(40, viewport.width - IMAGE_FIT_INSET);
  const availH = Math.max(40, viewport.height - IMAGE_FIT_INSET);

  if (mode === 'fit-screen') {
    // Cap at 100% so small icons/sprites open crisply at actual size without blurring
    return clampZoom(Math.min(1, availW / natural.width, availH / natural.height));
  }

  if (mode === 'fit-width') {
    const initialZoom = availW / natural.width;
    const willOverflowVertically = natural.height * initialZoom > availH;
    const effectiveAvailW = willOverflowVertically ? Math.max(40, availW - SCROLLBAR_RESERVE) : availW;
    return clampZoom(effectiveAvailW / natural.width);
  }

  // mode === 'fit-height'
  const initialZoom = availH / natural.height;
  const willOverflowHorizontally = natural.width * initialZoom > availW;
  const effectiveAvailH = willOverflowHorizontally ? Math.max(40, availH - SCROLLBAR_RESERVE) : availH;
  return clampZoom(effectiveAvailH / natural.height);
}

export const MediaViewer: React.FC<MediaViewerProps> = ({
  file,
  onRetryBase64,
  canForceTextOpen = false,
  onForceTextOpen,
}) => {
  const ext = getFileExtension(file.name);
  const resolvedMime = file.mimeType || inferMimeType(file.name);
  const isPdf = isPdfFile(file.name, resolvedMime);
  const isAudio = isAudioFile(file.name, resolvedMime);
  const isVideo = isVideoFile(file.name);
  const isImg = isImageFile(file.name);
  const isSvg = ext === 'svg';
  const isGenericBinary = !isPdf && !isAudio && !isVideo && !isImg;
  const formattedSize = formatFileSize(file.size);

  // Image controls state
  const [manualZoom, setManualZoom] = useState(1);
  const [fitMode, setFitMode] = useState<ImageFitMode>('fit-screen');
  const [showGrid, setShowGrid] = useState(true);
  const [showSvgCode, setShowSvgCode] = useState(false);
  const [imgDimensions, setImgDimensions] = useState<{ width: number; height: number } | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number } | null>(null);
  const [isDraggingPan, setIsDraggingPan] = useState(false);

  const imageViewportRef = useRef<HTMLDivElement>(null);
  const imageElementRef = useRef<HTMLImageElement>(null);
  const dragPanRef = useRef<{
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);
  /** Stores the normalized (u, v) image coordinate and viewport offset to keep anchored across zoom changes */
  const pendingScrollAnchorRef = useRef<{
    u: number;
    v: number;
    focalOffsetX: number;
    focalOffsetY: number;
  } | null>(null);

  // Video controls state
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(12.5);

  // Manage Blob Object URL lifecycle cleanly for PDF, Audio, and Video playback
  const mediaBlob = useMemo(() => {
    if (!isPdf && !isAudio && !isVideo) return null;
    if (file.binaryUrl && !file.binaryUrl.startsWith('data:')) {
      return null;
    }
    return buildFileBlob(file, resolvedMime);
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

  // Memoize the resolved image source so <img> stays stable across renders and re-syncs only when file payload changes
  const imageSrc = useMemo(() => {
    if (!isImg) return '';
    if (file.binaryUrl) return file.binaryUrl;
    if (isSvg) {
      return `data:image/svg+xml;utf8,${encodeURIComponent(file.content)}`;
    }
    if (file.content && (file.encoding === 'base64' || file.isBinary)) {
      return `data:${resolvedMime || 'image/png'};base64,${file.content}`;
    }
    return '';
  }, [isImg, file.binaryUrl, isSvg, file.content, file.encoding, file.isBinary, resolvedMime]);

  /**
   * Reads intrinsic pixel dimensions from an <img> element (with SVG viewBox and rendered-box fallbacks)
   * so synchronously-decoded data: URLs and cached images never miss their dimensions.
   */
  const syncImageDimensions = useCallback(
    (target: HTMLImageElement | null, allowRenderedFallback = false) => {
      if (!target) return;
      let width = target.naturalWidth;
      let height = target.naturalHeight;

      if ((!width || !height) && isSvg) {
        const parsed = parseSvgDimensions(file.content);
        width = parsed?.width || 600;
        height = parsed?.height || 450;
      }

      if ((!width || !height) && allowRenderedFallback) {
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          width = Math.round(rect.width);
          height = Math.round(rect.height);
        }
      }

      if (width > 0 && height > 0) {
        setImgDimensions(prev =>
          prev && prev.width === width && prev.height === height ? prev : { width, height }
        );
      }
    },
    [isSvg, file.content]
  );

  // Synchronously read dimensions if Chrome already decoded the data: URL or cached image before onLoad attached
  useLayoutEffect(() => {
    if (!isImg || showSvgCode) return;
    const img = imageElementRef.current;
    if (img && img.complete) {
      syncImageDimensions(img);
    }
  }, [isImg, showSvgCode, imageSrc, syncImageDimensions]);

  // Derive the active image zoom synchronously so sticky fit modes update without a flash frame
  const displayedZoom = useMemo(() => {
    if (fitMode === 'manual') return manualZoom;
    if (fitMode === 'actual') return 1;
    if (imgDimensions && viewportSize) {
      return computeImageFitZoom(fitMode, imgDimensions, viewportSize);
    }
    return 1;
  }, [fitMode, manualZoom, imgDimensions, viewportSize]);

  const displayedZoomRef = useRef(displayedZoom);
  displayedZoomRef.current = displayedZoom;

  // Measure the outer image viewport with ResizeObserver so sticky Fit modes react to window/sidebar resizes
  useEffect(() => {
    if (!isImg || showSvgCode) return;
    const viewport = imageViewportRef.current;
    if (!viewport) return;

    const updateSize = () => {
      const nextWidth = viewport.offsetWidth;
      const nextHeight = viewport.offsetHeight;
      if (nextWidth <= 0 || nextHeight <= 0) return;
      setViewportSize(prev => {
        if (prev && Math.abs(prev.width - nextWidth) <= 1 && Math.abs(prev.height - nextHeight) <= 1) {
          return prev;
        }
        return { width: nextWidth, height: nextHeight };
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [isImg, showSvgCode]);

  /**
   * Captures the image point currently under (clientX, clientY) — or the viewport center if omitted —
   * so useLayoutEffect can restore that exact focal point immediately after React applies the new layout size.
   */
  const captureZoomAnchor = useCallback((clientX?: number, clientY?: number) => {
    const viewport = imageViewportRef.current;
    const img = imageElementRef.current;
    if (!viewport || !img) return;

    const vpRect = viewport.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    if (imgRect.width <= 0 || imgRect.height <= 0) return;

    const focalClientX = clientX ?? vpRect.left + viewport.clientWidth / 2;
    const focalClientY = clientY ?? vpRect.top + viewport.clientHeight / 2;

    pendingScrollAnchorRef.current = {
      u: (focalClientX - imgRect.left) / imgRect.width,
      v: (focalClientY - imgRect.top) / imgRect.height,
      focalOffsetX: focalClientX - vpRect.left,
      focalOffsetY: focalClientY - vpRect.top,
    };
  }, []);

  // Re-align scroll position to the captured focal point right after DOM layout updates to the new zoom size
  useLayoutEffect(() => {
    const anchor = pendingScrollAnchorRef.current;
    if (!anchor) return;
    pendingScrollAnchorRef.current = null;

    const viewport = imageViewportRef.current;
    const img = imageElementRef.current;
    if (!viewport || !img) return;

    const vpRect = viewport.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    if (imgRect.width <= 0 || imgRect.height <= 0) return;

    const currentPointX = imgRect.left + anchor.u * imgRect.width;
    const currentPointY = imgRect.top + anchor.v * imgRect.height;
    const targetX = vpRect.left + anchor.focalOffsetX;
    const targetY = vpRect.top + anchor.focalOffsetY;

    viewport.scrollLeft += currentPointX - targetX;
    viewport.scrollTop += currentPointY - targetY;
  }, [displayedZoom]);

  const handleZoomByFactor = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      // Fallback safeguard: ensure intrinsic dimensions are populated before applying zoom
      if (!imgDimensions && imageElementRef.current) {
        syncImageDimensions(imageElementRef.current, true);
      }
      const current = displayedZoomRef.current;
      let next = clampZoom(current * factor);
      // Snap cleanly to 100% when stepping across 1.0 via toolbar buttons
      if (clientX === undefined && ((current < 0.99 && next > 1.01) || (current > 1.01 && next < 0.99))) {
        next = 1;
      }
      captureZoomAnchor(clientX, clientY);
      setFitMode('manual');
      setManualZoom(next);
    },
    [captureZoomAnchor, imgDimensions, syncImageDimensions]
  );

  const handleSetFitMode = useCallback(
    (nextMode: Exclude<ImageFitMode, 'manual'>) => {
      if (!imgDimensions && imageElementRef.current) {
        syncImageDimensions(imageElementRef.current, true);
      }
      if (nextMode === 'actual') {
        captureZoomAnchor();
        setManualZoom(1);
      } else {
        pendingScrollAnchorRef.current = null;
      }
      setFitMode(nextMode);
    },
    [captureZoomAnchor, imgDimensions, syncImageDimensions]
  );

  // Attach a non-passive wheel listener so Ctrl/Cmd + Mouse Wheel zooms smoothly under the cursor
  useEffect(() => {
    if (!isImg || showSvgCode) return;
    const viewport = imageViewportRef.current;
    if (!viewport) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      // Scale smoothly for both discrete mouse wheel notches and trackpad pinch gestures
      const intensity = Math.min(0.35, Math.max(0.06, Math.abs(e.deltaY) * 0.002));
      const factor = e.deltaY < 0 ? 1 + intensity : 1 / (1 + intensity);
      handleZoomByFactor(factor, e.clientX, e.clientY);
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [isImg, showSvgCode, file.id, handleZoomByFactor]);

  // Handle global mousemove/mouseup while click-and-drag panning a zoomed image
  useEffect(() => {
    if (!isDraggingPan) return;

    const handleMouseMove = (e: MouseEvent) => {
      const drag = dragPanRef.current;
      const viewport = imageViewportRef.current;
      if (!drag || !viewport) return;
      viewport.scrollLeft = drag.startScrollLeft - (e.clientX - drag.startX);
      viewport.scrollTop = drag.startScrollTop - (e.clientY - drag.startY);
    };

    const handleMouseUp = () => {
      dragPanRef.current = null;
      setIsDraggingPan(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingPan]);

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

  const handleToggleVideoPlay = () => {
    const vid = videoRef.current;
    if (vid && effectiveMediaUrl) {
      if (vid.paused) {
        vid.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      } else {
        vid.pause();
        setIsPlaying(false);
      }
      return;
    }
    setIsPlaying(prev => !prev);
  };

  // Demo canvas animation when inspecting a sample video file without a streamable binaryUrl
  useEffect(() => {
    if (isVideo && !effectiveMediaUrl && canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let animationFrameId: number;
      let frame = 0;
      let lastStateUpdate = performance.now();

      const renderCanvas = () => {
        if (!isPlaying) return;
        frame++;
        const t = frame * 0.03;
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
        ctx.fillText('FreshFood Rocks Stream Telemetry', w / 2, h / 2 - 110);

        ctx.fillStyle = '#38bdf8';
        ctx.font = '14px monospace';
        ctx.fillText('Stream Telemetry Active | FPS: 60', w / 2, h / 2 + 120);

        const now = performance.now();
        if (now - lastStateUpdate > 500) {
          lastStateUpdate = now;
          setCurrentTime(c => (c >= duration ? 0 : c + 0.5));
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
        ctx.fillText('Click Play button below to stream video', w / 2, h / 2 + 20);
      }

      return () => {
        cancelAnimationFrame(animationFrameId);
      };
    }
  }, [isVideo, effectiveMediaUrl, file.name, isPlaying, duration]);

  const handleDownload = () => {
    const link = document.createElement('a');
    link.download = file.name;

    if (isSvg) {
      const svgBlob = new Blob([file.content], { type: 'image/svg+xml;charset=utf-8' });
      const tempUrl = URL.createObjectURL(svgBlob);
      link.href = tempUrl;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(tempUrl), 1000);
      return;
    }

    const blob = mediaBlob || buildFileBlob(file, resolvedMime);
    if (blob) {
      const tempUrl = URL.createObjectURL(blob);
      link.href = tempUrl;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(tempUrl), 1000);
      return;
    }

    if (file.binaryUrl) {
      link.href = file.binaryUrl;
      link.click();
    }
  };

  // 1. PDF Document Rendering (Chrome built-in viewer via Blob URL iframe)
  if (isPdf) {
    const hasDecodablePdf = Boolean(effectiveMediaUrl);
    return (
      <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#141416] select-auto">
        {/* Toolbar */}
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

        {/* Built-in Chrome PDFium Iframe */}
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

            {effectiveMediaUrl ? (
              <audio
                key={effectiveMediaUrl}
                controls
                src={effectiveMediaUrl}
                className="w-full"
              />
            ) : (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
                <span>No playable audio data loaded.</span>
                {onRetryBase64 && (
                  <button
                    type="button"
                    onClick={onRetryBase64}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shrink-0"
                  >
                    Reload Base64
                  </button>
                )}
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
        {/* Toolbar */}
        <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-semibold text-slate-900 dark:text-white">{file.name}</span>
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] normal-case font-mono text-emerald-700 dark:text-emerald-400">
              {ext}
            </span>
            {formattedSize && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                ({formattedSize})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-slate-500 dark:text-zinc-400">
            <span>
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

        {/* Player Container */}
        <div className="flex-1 flex items-center justify-center p-6 bg-slate-100 dark:bg-[#0c0c0e]">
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
                  onClick={handleToggleVideoPlay}
                  className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-semibold transition"
                  title={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-black" />}
                </button>
                <div className="font-mono text-xs text-zinc-300">
                  {Math.floor(currentTime)}s / {Math.floor(duration)}s
                </div>
              </div>

              {/* Progress bar */}
              <div className="flex-1 mx-4">
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.1}
                  value={currentTime}
                  onChange={e => {
                    const nextTime = parseFloat(e.target.value);
                    setCurrentTime(nextTime);
                    if (videoRef.current) {
                      videoRef.current.currentTime = nextTime;
                    }
                  }}
                  className="w-full accent-emerald-500 cursor-pointer h-1.5 bg-zinc-750 rounded-lg"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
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

  // 5. Image File Rendering
  const renderedWidth = imgDimensions ? Math.max(1, Math.round(imgDimensions.width * displayedZoom)) : null;
  const renderedHeight = imgDimensions ? Math.max(1, Math.round(imgDimensions.height * displayedZoom)) : null;
  const canPan = Boolean(
    renderedWidth &&
      renderedHeight &&
      viewportSize &&
      (renderedWidth + IMAGE_FIT_INSET - 4 > viewportSize.width ||
        renderedHeight + IMAGE_FIT_INSET - 4 > viewportSize.height)
  );

  const handleImageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || showSvgCode || !canPan) return;
    const viewport = imageViewportRef.current;
    if (!viewport) return;

    // Ignore clicks on the native scrollbars so scrollbar thumb dragging works normally
    const vpRect = viewport.getBoundingClientRect();
    if (e.clientX >= vpRect.left + viewport.clientWidth || e.clientY >= vpRect.top + viewport.clientHeight) {
      return;
    }

    e.preventDefault();
    dragPanRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: viewport.scrollLeft,
      startScrollTop: viewport.scrollTop,
    };
    setIsDraggingPan(true);
  };

  return (
    <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-[#141416] select-auto">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-semibold text-slate-900 dark:text-white truncate">{file.name}</span>
          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-mono text-emerald-700 dark:text-emerald-400 shrink-0">
            {ext}
          </span>
          {imgDimensions && (
            <span className="text-slate-500 dark:text-zinc-500 font-mono text-[11px] shrink-0">
              ({imgDimensions.width} × {imgDimensions.height}px)
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {isSvg && (
            <>
              <button
                type="button"
                onClick={() => setShowSvgCode(!showSvgCode)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded transition text-xs ${
                  showSvgCode
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200'
                }`}
              >
                <Code className="w-3.5 h-3.5" />
                <span>{showSvgCode ? 'Preview' : 'View SVG Code'}</span>
              </button>
              <div className="h-4 w-px bg-slate-300 dark:bg-zinc-700 mx-1" />
            </>
          )}

          {/* Incremental Zoom Controls */}
          <button
            type="button"
            disabled={showSvgCode}
            onClick={() => handleZoomByFactor(1 / ZOOM_BUTTON_FACTOR)}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded text-slate-600 dark:text-zinc-300 transition disabled:opacity-40 disabled:cursor-not-allowed"
            title="Zoom Out (Ctrl + Scroll Down)"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="font-mono text-[11px] text-slate-600 dark:text-zinc-300 min-w-[46px] text-center">
            {Math.round(displayedZoom * 100)}%
          </span>
          <button
            type="button"
            disabled={showSvgCode}
            onClick={() => handleZoomByFactor(ZOOM_BUTTON_FACTOR)}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded text-slate-600 dark:text-zinc-300 transition disabled:opacity-40 disabled:cursor-not-allowed"
            title="Zoom In (Ctrl + Scroll Up)"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-slate-300 dark:bg-zinc-700 mx-1" />

          {/* Fit Mode & Actual Size Controls */}
          <button
            type="button"
            disabled={showSvgCode}
            onClick={() => handleSetFitMode('fit-screen')}
            className={`p-1.5 rounded transition disabled:opacity-40 disabled:cursor-not-allowed ${
              fitMode === 'fit-screen'
                ? 'bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
            title="Fit to Screen (no upscaling)"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={showSvgCode}
            onClick={() => handleSetFitMode('fit-width')}
            className={`p-1.5 rounded transition disabled:opacity-40 disabled:cursor-not-allowed ${
              fitMode === 'fit-width'
                ? 'bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
            title="Fit Width"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={showSvgCode}
            onClick={() => handleSetFitMode('fit-height')}
            className={`p-1.5 rounded transition disabled:opacity-40 disabled:cursor-not-allowed ${
              fitMode === 'fit-height'
                ? 'bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
            title="Fit Height"
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={showSvgCode}
            onClick={() => handleSetFitMode('actual')}
            className={`p-1.5 rounded transition disabled:opacity-40 disabled:cursor-not-allowed ${
              fitMode === 'actual'
                ? 'bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
            title="Actual Size (100%)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-slate-300 dark:bg-zinc-700 mx-1" />

          <button
            type="button"
            disabled={showSvgCode}
            onClick={() => setShowGrid(!showGrid)}
            className={`p-1.5 rounded transition disabled:opacity-40 disabled:cursor-not-allowed ${
              showGrid
                ? 'bg-slate-200 dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
            title="Toggle Transparency Checkerboard"
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded text-slate-600 dark:text-zinc-300 transition"
            title="Download Image"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Image Area or SVG Code */}
      {showSvgCode ? (
        <div className="flex-1 min-h-0 overflow-auto p-4 bg-slate-100 dark:bg-[#0a0a0c]">
          <pre className="text-xs font-mono text-emerald-700 dark:text-emerald-300 bg-white dark:bg-zinc-950 p-6 rounded-xl border border-slate-200 dark:border-zinc-800 leading-relaxed select-text">
            <code>{file.content}</code>
          </pre>
        </div>
      ) : (
        <div
          ref={imageViewportRef}
          onMouseDown={handleImageMouseDown}
          className={`flex-1 min-h-0 relative overflow-auto bg-slate-100 dark:bg-[#0a0a0c] ${
            isDraggingPan ? 'cursor-grabbing' : canPan ? 'cursor-grab' : ''
          }`}
        >
          {/*
            Using a min-w-full min-h-full w-max flex wrapper with m-auto on the inner card
            centers images smaller than the viewport while keeping oversized zoomed images
            anchored cleanly in positive scroll coordinates (scrollTop >= 0, scrollLeft >= 0)
            so all four edges (top, bottom, left, right) remain fully scrollable.
          */}
          <div className="min-w-full min-h-full w-max flex p-6 box-border">
            <div
              className={`m-auto relative rounded-xl border border-slate-300 dark:border-zinc-800/80 p-4 flex items-center justify-center shadow-xl shrink-0 ${
                showGrid
                  ? 'bg-[linear-gradient(45deg,#e2e8f0_25%,transparent_25%),linear-gradient(-45deg,#e2e8f0_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#e2e8f0_75%),linear-gradient(-45deg,transparent_75%,#e2e8f0_75%)] dark:bg-[linear-gradient(45deg,#1f1f23_25%,transparent_25%),linear-gradient(-45deg,#1f1f23_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#1f1f23_75%),linear-gradient(-45deg,transparent_75%,#1f1f23_75%)] bg-[size:20px_20px] bg-white dark:bg-[#141416]'
                  : 'bg-white dark:bg-zinc-900/60'
              }`}
            >
              <img
                ref={imageElementRef}
                src={imageSrc}
                alt={file.name}
                draggable={false}
                onDragStart={e => e.preventDefault()}
                onLoad={e => syncImageDimensions(e.currentTarget, true)}
                style={
                  renderedWidth && renderedHeight
                    ? {
                        width: `${renderedWidth}px`,
                        height: `${renderedHeight}px`,
                        maxWidth: 'none',
                        maxHeight: 'none',
                      }
                    : {
                        maxWidth: '100%',
                        maxHeight: '70vh',
                      }
                }
                className="block rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
