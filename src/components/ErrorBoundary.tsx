import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  handleClearDraftAndReload = (): void => {
    try {
      window.localStorage.removeItem('lj_unsaved_bill_draft');
      window.localStorage.removeItem('nsm_unsaved_bill_draft_v1');
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4 py-10">
          <div className="w-full max-w-md rounded-2xl border border-[#E8DEC8] bg-white p-7 text-center shadow-lg">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-[#B8860B]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-[#0B132B]">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-[#5C5346]">
              Your saved bills, stock, and showroom settings are safe. Reload the app to continue billing.
            </p>
            {this.state.errorMessage && (
              <div className="mt-4 rounded-lg border border-[#E8DEC8] bg-[#FAF7F2] px-3 py-2 text-left font-mono text-xs text-[#6E6354] break-words">
                {this.state.errorMessage}
              </div>
            )}
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={this.handleReload}
                className="btn-gold inline-flex min-h-[44px] items-center justify-center gap-2 px-5 text-sm font-bold"
              >
                <RefreshCw className="h-4 w-4" />
                Reload App
              </button>
              <button
                type="button"
                onClick={this.handleClearDraftAndReload}
                className="btn-secondary inline-flex min-h-[44px] items-center justify-center gap-2 px-4 text-xs font-semibold"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                Clear Draft &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
