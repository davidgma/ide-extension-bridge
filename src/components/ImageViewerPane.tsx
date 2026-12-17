/**
 * Interactive Image & SVG Viewer Pane for Monarch IDE.
 *
 * Extracted from MediaViewer to keep image zoom, sticky fit modes, focal-point wheel zoom,
 * click-and-drag panning, checkerboard transparency toggle, SVG code inspection, and image
 * decode error handling cleanly isolated and backed by ImageViewportController and MediaBlobManager.
 *
 * SVGs are always rendered inside an <img> tag via a data:image/svg+xml URL so browser
 * image-isolation blocks embedded script execution inside untrusted SVG files.
 *
 * Official Documentation:
 * - ResizeObserver API: https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
 * - WheelEvent API: https://developer.mozilla.org/en-US/docs/Web/API/WheelEvent
 * - HTMLImageElement.naturalWidth: https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/naturalWidth
 */

import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
  Grid,
  Image as ImageIcon,
  Code,
  Maximize2,
  ArrowLeftRight,
  ArrowUpDown,
  AlertTriangle,
  RotateCw,
} from 'lucide-react';
import { CloudFile } from '../types/ide';
import {
  Dimensions,
  ImageFitMode,
  ScrollAnchor,
  imageViewportController,
} from '../core/ImageViewportController';
import { mediaBlobManager } from '../services/MediaBlobManager';

interface ImageViewerPaneProps {
  file: CloudFile;
  ext: string;
  resolvedMime: string;
  isSvg: boolean;
  onDownload: () => void;
  onRetryBase64?: () => void;
}

export const ImageViewerPane: React.FC<ImageViewerPaneProps> = ({
  file,
  ext,
  resolvedMime,
  isSvg,
  onDownload,
  onRetryBase64,
}) => {
  const [manualZoom, setManualZoom] = useState(1);
  const [fitMode, setFitMode] = useState<ImageFitMode>('fit-screen');
  const [showGrid, setShowGrid] = useState(true);
  const [showSvgCode, setShowSvgCode] = useState(false);
  const [imgDimensions, setImgDimensions] = useState<Dimensions | null>(null);
  const [viewportSize, setViewportSize] = useState<Dimensions | null>(null);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const [imageLoadError, setImageLoadError] = useState(false);

  const imageViewportRef = useRef<HTMLDivElement>(null);
  const imageElementRef = useRef<HTMLImageElement>(null);
  const dragPanRef = useRef<{
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);
  const pendingScrollAnchorRef = useRef<ScrollAnchor | null>(null);

  // Memoize the resolved image source so <img> stays stable across renders
  const imageSrc = useMemo(
    () => mediaBlobManager.resolveImageSource(file, resolvedMime, isSvg),
    [file, resolvedMime, isSvg]
  );

  // Reset cached dimensions and error state whenever the image payload changes in-place
  useEffect(() => {
    setImgDimensions(null);
    setImageLoadError(false);
  }, [imageSrc]);

  /**
   * Reads intrinsic pixel dimensions from an <img> element (with SVG viewBox and rendered-box
   * fallbacks) so synchronously decoded data: URLs and cached images never miss their dimensions.
   */
  const syncImageDimensions = useCallback(
    (target: HTMLImageElement | null, allowRenderedFallback = false) => {
      if (!target) return;
      let width = target.naturalWidth;
      let height = target.naturalHeight;

      if ((!width || !height) && isSvg) {
        const parsed = imageViewportController.parseSvgDimensions(file.content);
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

  // Synchronously read dimensions if Chrome already decoded the image before onLoad attached
  useLayoutEffect(() => {
    if (showSvgCode || imageLoadError) return;
    const img = imageElementRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      syncImageDimensions(img);
    }
  }, [showSvgCode, imageLoadError, imageSrc, syncImageDimensions]);

  // Derive active zoom synchronously so sticky fit modes update without a flash frame
  const displayedZoom = useMemo(() => {
    if (fitMode === 'manual') return manualZoom;
    if (fitMode === 'actual') return 1;
    if (imgDimensions && viewportSize) {
      return imageViewportController.computeFitZoom(fitMode, imgDimensions, viewportSize);
    }
    return 1;
  }, [fitMode, manualZoom, imgDimensions, viewportSize]);

  const displayedZoomRef = useRef(displayedZoom);
  displayedZoomRef.current = displayedZoom;

  // Measure the outer image viewport with ResizeObserver so sticky Fit modes react to resizes
  useEffect(() => {
    if (showSvgCode || imageLoadError) return;
    const viewport = imageViewportRef.current;
    if (!viewport) return;

    const updateSize = () => {
      const nextWidth = viewport.offsetWidth;
      const nextHeight = viewport.offsetHeight;
      if (nextWidth <= 0 || nextHeight <= 0) return;
      setViewportSize(prev => {
        if (
          prev &&
          Math.abs(prev.width - nextWidth) <= 1 &&
          Math.abs(prev.height - nextHeight) <= 1
        ) {
          return prev;
        }
        return { width: nextWidth, height: nextHeight };
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [showSvgCode, imageLoadError]);

  const captureZoomAnchor = useCallback((clientX?: number, clientY?: number) => {
    const viewport = imageViewportRef.current;
    const img = imageElementRef.current;
    if (!viewport || !img) return;
    pendingScrollAnchorRef.current = imageViewportController.captureAnchor(
      viewport.getBoundingClientRect(),
      viewport.clientWidth,
      viewport.clientHeight,
      img.getBoundingClientRect(),
      clientX,
      clientY
    );
  }, []);

  // Re-align scroll position to the captured focal point right after DOM layout updates
  useLayoutEffect(() => {
    const anchor = pendingScrollAnchorRef.current;
    if (!anchor) return;
    pendingScrollAnchorRef.current = null;

    const viewport = imageViewportRef.current;
    const img = imageElementRef.current;
    if (!viewport || !img) return;

    const delta = imageViewportController.computeAnchorScrollDelta(
      anchor,
      viewport.getBoundingClientRect(),
      img.getBoundingClientRect()
    );
    if (!delta) return;

    viewport.scrollLeft += delta.deltaX;
    viewport.scrollTop += delta.deltaY;
  }, [displayedZoom]);

  const handleZoomByFactor = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      if (!imgDimensions && imageElementRef.current) {
        syncImageDimensions(imageElementRef.current, true);
      }
      const next = imageViewportController.computeNextZoom(
        displayedZoomRef.current,
        factor,
        clientX === undefined
      );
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

  // Attach non-passive wheel listener so Ctrl/Cmd + Mouse Wheel zooms smoothly under cursor
  useEffect(() => {
    if (showSvgCode || imageLoadError) return;
    const viewport = imageViewportRef.current;
    if (!viewport) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = imageViewportController.computeWheelZoomFactor(e.deltaY);
      handleZoomByFactor(factor, e.clientX, e.clientY);
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [showSvgCode, imageLoadError, file.id, handleZoomByFactor]);

  // Global mousemove/mouseup while click-and-drag panning a zoomed image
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

  const renderedDims = useMemo<Dimensions | null>(() => {
    if (!imgDimensions) return null;
    return {
      width: Math.max(1, Math.round(imgDimensions.width * displayedZoom)),
      height: Math.max(1, Math.round(imgDimensions.height * displayedZoom)),
    };
  }, [imgDimensions, displayedZoom]);

  const canPan = imageViewportController.canPan(renderedDims, viewportSize);
  const controlsDisabled = showSvgCode || imageLoadError || !imageSrc;

  const handleImageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || controlsDisabled || !canPan) return;
    const viewport = imageViewportRef.current;
    if (!viewport) return;

    // Ignore clicks on native scrollbars so scrollbar thumb dragging works normally
    const vpRect = viewport.getBoundingClientRect();
    if (
      e.clientX >= vpRect.left + viewport.clientWidth ||
      e.clientY >= vpRect.top + viewport.clientHeight
    ) {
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
          {imgDimensions && !imageLoadError && (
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
            disabled={controlsDisabled}
            onClick={() => handleZoomByFactor(1 / imageViewportController.zoomButtonFactor)}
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
            disabled={controlsDisabled}
            onClick={() => handleZoomByFactor(imageViewportController.zoomButtonFactor)}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded text-slate-600 dark:text-zinc-300 transition disabled:opacity-40 disabled:cursor-not-allowed"
            title="Zoom In (Ctrl + Scroll Up)"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-slate-300 dark:bg-zinc-700 mx-1" />

          {/* Fit Mode & Actual Size Controls */}
          <button
            type="button"
            disabled={controlsDisabled}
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
            disabled={controlsDisabled}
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
            disabled={controlsDisabled}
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
            disabled={controlsDisabled}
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
            disabled={controlsDisabled}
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
            onClick={onDownload}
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
      ) : imageLoadError || !imageSrc ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 text-center bg-slate-100 dark:bg-[#0a0a0c] space-y-3">
          <AlertTriangle className="w-8 h-8 text-red-600 dark:text-red-400" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            Unable to decode image
          </div>
          <p className="text-xs text-slate-600 dark:text-zinc-400 max-w-md">
            The image data for {file.name} could not be rendered in this browser. Try reloading it as Base64 or downloading the file directly.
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
              onClick={onDownload}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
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
            anchored cleanly in positive scroll coordinates so all four edges stay scrollable.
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
                onLoad={e => {
                  setImageLoadError(false);
                  syncImageDimensions(e.currentTarget, true);
                }}
                onError={() => setImageLoadError(true)}
                style={
                  renderedDims
                    ? {
                        width: `${renderedDims.width}px`,
                        height: `${renderedDims.height}px`,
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
