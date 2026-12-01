import { Component, type ErrorInfo, type ReactNode } from "react";
import { btn } from "./bits";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Log only non-sensitive diagnostic info (never user/session/form state)
    console.error("ErrorBoundary caught UI error:", error.name, error.message, info.componentStack);
  }

  private reset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" data-testid="error-boundary-fallback" className="mx-auto my-12 max-w-lg rounded-2xl border border-line bg-white p-8 text-center shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-gold-ink">BYDIQ</p>
          <h2 className="mt-2 font-serif text-2xl font-bold text-navy">
            {this.props.fallbackTitle ?? "Something went wrong"}
          </h2>
          <p className="mt-2 text-sm text-ink-2">
            An unexpected display error occurred on this view. Your session and data remain safe.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button type="button" data-testid="error-boundary-retry" onClick={this.reset} className={btn.navy}>
              Try again
            </button>
            <a href="/" className={btn.outline}>
              Go to Home
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
