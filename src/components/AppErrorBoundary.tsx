/**
 * Top-Level React Error Boundary Class Component for Monarch IDE.
 *
 * Uses React's official object-oriented error boundary lifecycle (`getDerivedStateFromError`
 * and `componentDidCatch`) so an unexpected render error never leaves the user with a blank
 * screen and always offers one-click workspace recovery.
 *
 * Official Documentation:
 * - React Error Boundaries: https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary
 * - TypeScript Classes: https://www.typescriptlang.org/docs/handbook/2/classes.html
 */

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw, RefreshCw } from 'lucide-react';
import { APP_NAME, APP_VERSION } from '../data/appMetadata';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[${APP_NAME}] Uncaught render error:`, error, info.componentStack);
  }

  private handleResetBoundary = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  private handleReloadPage = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-[#141417] text-slate-900 dark:text-zinc-100 p-6 select-auto">
        <div
          role="alert"
          className="w-full max-w-lg rounded-2xl border border-red-300 dark:border-red-500/40 bg-white dark:bg-[#1c1c20] shadow-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 bg-red-50/70 dark:bg-red-950/30 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 dark:text-white">
                {APP_NAME} encountered an unexpected error
              </h1>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                Version {APP_VERSION} &bull; Your saved cloud files and local preferences remain intact.
              </p>
            </div>
          </div>

          <div className="p-5 space-y-4 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 font-mono text-[11px] text-red-700 dark:text-red-300 break-words">
              {this.state.errorMessage}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={this.handleResetBoundary}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-800 dark:text-zinc-200 font-medium transition"
              >
                <RotateCcw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span>Try Again</span>
              </button>
              <button
                type="button"
                onClick={this.handleReloadPage}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reload Workspace</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
