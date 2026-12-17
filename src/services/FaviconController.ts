/**
 * Encapsulated Dynamic Favicon Controller for Monarch IDE.
 * Manages the browser tab favicon links in document.head, switching between black
 * (standalone/disconnected) and deep red (#dc2626, Clockie H2 bridge connected) while respecting
 * Vite's configured BASE_URL for root or subpath deployments.
 *
 * Official Documentation:
 * - HTML <link rel="icon"> on MDN: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel#icon
 * - Vite Env Variables (BASE_URL): https://vite.dev/guide/env-and-mode.html
 * - SVG Favicons on MDN: https://developer.mozilla.org/en-US/docs/Web/SVG
 */

export class FaviconController {
  private readonly inactiveSvgHref: string;
  private readonly activeSvgHref: string;
  private readonly inactivePngHref: string;
  private readonly activePngHref: string;

  constructor(baseUrl: string = import.meta.env.BASE_URL || '/') {
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.inactiveSvgHref = `${normalizedBase}favicon.svg`;
    this.activeSvgHref = `${normalizedBase}favicon-active.svg`;
    this.inactivePngHref = `${normalizedBase}favicon.png`;
    this.activePngHref = `${normalizedBase}favicon-active.png`;
  }

  /**
   * Synchronizes both the legacy PNG alternate icon and primary SVG icon with bridge connection state.
   */
  public sync(isBridgeActive: boolean, doc: Document = document): void {
    const targetSvgHref = isBridgeActive ? this.activeSvgHref : this.inactiveSvgHref;
    const targetPngHref = isBridgeActive ? this.activePngHref : this.inactivePngHref;

    // Update the legacy PNG fallback first, then the primary SVG icon so modern browsers
    // continue to prioritize the crisp vector icon in the tab bar.
    this.ensureFaviconLink(doc, 'favicon-png', 'alternate icon', 'image/png', targetPngHref, '32x32');
    this.ensureFaviconLink(doc, 'favicon-svg', 'icon', 'image/svg+xml', targetSvgHref);
  }

  private ensureFaviconLink(
    doc: Document,
    id: string,
    rel: string,
    type: string,
    href: string,
    sizes?: string
  ): HTMLLinkElement {
    let link = doc.getElementById(id) as HTMLLinkElement | null;
    if (!link) {
      link = doc.createElement('link');
      link.id = id;
      link.rel = rel;
      link.type = type;
      if (sizes) {
        link.setAttribute('sizes', sizes);
      }
      doc.head.appendChild(link);
    }
    if (link.getAttribute('href') !== href) {
      link.setAttribute('href', href);
    }
    return link;
  }
}

/** Shared singleton instance used by useDynamicFavicon */
export const faviconController = new FaviconController();
