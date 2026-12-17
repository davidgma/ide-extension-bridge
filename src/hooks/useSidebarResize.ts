/**
 * Resizable Sidebar Splitter Hook for Monarch IDE.
 *
 * Synchronizes the persisted sidebar width into the `--monarch-sidebar-width` CSS custom
 * property (avoiding inline JSX styles), tracks pointer drag gestures smoothly, and
 * guarantees `window` listener cleanup even if the component unmounts mid-drag.
 *
 * Official Documentation:
 * - MDN CSS Custom Properties: https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties
 * - React Hooks: https://react.dev/reference/react
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface UseSidebarResizeOptions {
  sidebarWidth: number;
  minWidth?: number;
  maxWidth?: number;
  defaultWidth?: number;
  onCommitWidth: (width: number) => void;
  onResetNotice?: (message: string) => void;
}

export function useSidebarResize({
  sidebarWidth,
  minWidth = 180,
  maxWidth = 560,
  defaultWidth = 260,
  onCommitWidth,
  onResetNotice,
}: UseSidebarResizeOptions) {
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  // Sync persisted sidebar width into CSS custom property without inline JSX styles
  useEffect(() => {
    document.documentElement.style.setProperty('--monarch-sidebar-width', `${sidebarWidth}px`);
  }, [sidebarWidth]);

  // Guarantee cleanup if the workspace unmounts while dragging the splitter
  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  const handleSidebarResizeMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      // Tear down any lingering drag listeners defensively
      activeDragCleanupRef.current?.();

      const startX = e.clientX;
      const startWidth = sidebarWidth;
      let latestWidth = startWidth;
      setIsResizingSidebar(true);

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const delta = moveEvent.clientX - startX;
        const clamped = Math.min(maxWidth, Math.max(minWidth, Math.round(startWidth + delta)));
        latestWidth = clamped;
        document.documentElement.style.setProperty('--monarch-sidebar-width', `${clamped}px`);
      };

      const cleanup = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
        activeDragCleanupRef.current = null;
        setIsResizingSidebar(false);
      };

      const handleMouseUp = () => {
        cleanup();
        onCommitWidth(latestWidth);
      };

      activeDragCleanupRef.current = cleanup;
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [sidebarWidth, minWidth, maxWidth, onCommitWidth]
  );

  const handleResetSidebarWidth = useCallback(() => {
    onCommitWidth(defaultWidth);
    onResetNotice?.(`Sidebar width reset to ${defaultWidth} px`);
  }, [defaultWidth, onCommitWidth, onResetNotice]);

  return {
    isResizingSidebar,
    handleSidebarResizeMouseDown,
    handleResetSidebarWidth,
  };
}
