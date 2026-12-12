import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#071D18] text-[#F4FBF8] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#204C40] bg-[#102B24] p-7 text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-[#F4FBF8]">PredictIQ Recovery</h1>
            <p className="text-sm text-[#B8D1C8]">{this.state.message}</p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.history.pushState({}, '', '/');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }}
                className="rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18]"
              >
                Return Home
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
