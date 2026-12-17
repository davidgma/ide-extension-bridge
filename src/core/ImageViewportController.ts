/**
 * Encapsulated Image Viewport & Zoom Math Controller for Monarch IDE.
 *
 * Centralizes all pure geometric calculations for the interactive image viewer:
 * - Zoom clamping (5% to 800%) and 100% step snapping
 * - SVG intrinsic dimension parsing (supporting both whitespace and comma-separated viewBox attributes)
 * - Sticky fit-mode scaling (fit-screen, fit-width, fit-height, actual) with scrollbar reserve
 * - Wheel gesture zoom-factor calculation
 * - Focal-point scroll-anchor capture and scroll delta calculation
 *
 * Official Documentation:
 * - HTMLImageElement.naturalWidth: https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/naturalWidth
 * - SVG viewBox Attribute: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/viewBox
 * - Element.getBoundingClientRect: https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect
 */

export type ImageFitMode = 'fit-screen' | 'fit-width' | 'fit-height' | 'actual' | 'manual';

export interface Dimensions {
  width: number;
  height: number;
}

export interface ScrollAnchor {
  u: number;
  v: number;
  focalOffsetX: number;
  focalOffsetY: number;
}

/**
 * Stateless domain controller encapsulating image fit, zoom, SVG sizing, and pan math.
 */
export class ImageViewportController {
  public readonly minZoom = 0.05;
  public readonly maxZoom = 8;
  public readonly zoomButtonFactor = 1.25;
  /** Outer viewport padding (p-6 => 48px) + card frame padding/border (p-4 + 2px => 34px) + 4px safety margin */
  public readonly fitInset = 86;
  /** Reserved scrollbar thickness when fitting one axis causes overflow along the perpendicular axis */
  public readonly scrollbarReserve = 18;

  /** Clamps a zoom multiplier within [minZoom, maxZoom] */
  public clampZoom(value: number): number {
    return Math.min(this.maxZoom, Math.max(this.minZoom, value));
  }

  /**
   * Computes the next zoom level when multiplying by a factor, optionally snapping cleanly
   * to 100% (1.0) when stepping across 1.0 via toolbar buttons.
   */
  public computeNextZoom(currentZoom: number, factor: number, snapToActual: boolean): number {
    let next = this.clampZoom(currentZoom * factor);
    if (snapToActual && ((currentZoom < 0.99 && next > 1.01) || (currentZoom > 1.01 && next < 0.99))) {
      next = 1;
    }
    return next;
  }

  /** Computes a smooth multiplicative zoom factor from a mouse wheel / trackpad pinch deltaY */
  public computeWheelZoomFactor(deltaY: number): number {
    const intensity = Math.min(0.35, Math.max(0.06, Math.abs(deltaY) * 0.002));
    return deltaY < 0 ? 1 + intensity : 1 / (1 + intensity);
  }

  /**
   * Extracts fallback intrinsic dimensions from an SVG's viewBox (whitespace or comma separated)
   * or width/height attributes when the browser reports naturalWidth/naturalHeight as 0.
   */
  public parseSvgDimensions(svgText: string): Dimensions | null {
    if (!svgText) return null;
    const svgTagMatch = svgText.match(/<svg\b[^>]*>/i);
    if (!svgTagMatch) return null;
    const tag = svgTagMatch[0];

    const viewBoxMatch = tag.match(
      /viewBox\s*=\s*["']\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?[\s,]+[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?[\s,]+([\d.eE+-]+)[\s,]+([\d.eE+-]+)\s*["']/i
    );
    if (viewBoxMatch) {
      const w = parseFloat(viewBoxMatch[1]);
      const h = parseFloat(viewBoxMatch[2]);
      if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        return { width: w, height: h };
      }
    }

    const widthMatch = tag.match(/\bwidth\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
    const heightMatch = tag.match(/\bheight\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
    if (widthMatch && heightMatch) {
      const w = parseFloat(widthMatch[1]);
      const h = parseFloat(heightMatch[1]);
      if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        return { width: w, height: h };
      }
    }

    return null;
  }

  /**
   * Computes the exact layout scale factor for sticky image fit modes using the outer
   * viewport box dimensions (offsetWidth/offsetHeight) to avoid ResizeObserver scrollbar loops.
   */
  public computeFitZoom(
    mode: Exclude<ImageFitMode, 'manual'>,
    natural: Dimensions,
    viewport: Dimensions
  ): number {
    if (mode === 'actual') return 1;

    const availW = Math.max(40, viewport.width - this.fitInset);
    const availH = Math.max(40, viewport.height - this.fitInset);

    if (mode === 'fit-screen') {
      // Cap at 100% so small icons/sprites open crisply at actual size without blurring
      return this.clampZoom(Math.min(1, availW / natural.width, availH / natural.height));
    }

    if (mode === 'fit-width') {
      const initialZoom = availW / natural.width;
      const willOverflowVertically = natural.height * initialZoom > availH;
      const effectiveAvailW = willOverflowVertically
        ? Math.max(40, availW - this.scrollbarReserve)
        : availW;
      return this.clampZoom(effectiveAvailW / natural.width);
    }

    // mode === 'fit-height'
    const initialZoom = availH / natural.height;
    const willOverflowHorizontally = natural.width * initialZoom > availW;
    const effectiveAvailH = willOverflowHorizontally
      ? Math.max(40, availH - this.scrollbarReserve)
      : availH;
    return this.clampZoom(effectiveAvailH / natural.height);
  }

  /** Returns whether the rendered image + frame exceeds the viewport and can be click-panned */
  public canPan(rendered: Dimensions | null, viewport: Dimensions | null): boolean {
    if (!rendered || !viewport) return false;
    return (
      rendered.width + this.fitInset - 4 > viewport.width ||
      rendered.height + this.fitInset - 4 > viewport.height
    );
  }

  /** Captures the normalized image focal coordinate (u, v) under a client coordinate or viewport center */
  public captureAnchor(
    viewportRect: DOMRect,
    viewportClientWidth: number,
    viewportClientHeight: number,
    imageRect: DOMRect,
    clientX?: number,
    clientY?: number
  ): ScrollAnchor | null {
    if (imageRect.width <= 0 || imageRect.height <= 0) return null;

    const focalClientX = clientX ?? viewportRect.left + viewportClientWidth / 2;
    const focalClientY = clientY ?? viewportRect.top + viewportClientHeight / 2;

    return {
      u: (focalClientX - imageRect.left) / imageRect.width,
      v: (focalClientY - imageRect.top) / imageRect.height,
      focalOffsetX: focalClientX - viewportRect.left,
      focalOffsetY: focalClientY - viewportRect.top,
    };
  }

  /** Computes the scrollLeft/scrollTop delta needed to restore a captured focal point after zooming */
  public computeAnchorScrollDelta(
    anchor: ScrollAnchor,
    viewportRect: DOMRect,
    imageRect: DOMRect
  ): { deltaX: number; deltaY: number } | null {
    if (imageRect.width <= 0 || imageRect.height <= 0) return null;
    const currentPointX = imageRect.left + anchor.u * imageRect.width;
    const currentPointY = imageRect.top + anchor.v * imageRect.height;
    const targetX = viewportRect.left + anchor.focalOffsetX;
    const targetY = viewportRect.top + anchor.focalOffsetY;
    return {
      deltaX: currentPointX - targetX,
      deltaY: currentPointY - targetY,
    };
  }
}

/** Shared singleton instance used by ImageViewerPane */
export const imageViewportController = new ImageViewportController();
