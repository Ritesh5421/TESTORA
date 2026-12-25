import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from './ui.js';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Catches render and lazy-route failures without blanking the whole shell. */
export class RouteErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Route render failed', error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <ErrorState
          message={this.state.error.message || 'An unexpected rendering error occurred.'}
          onRetry={() => this.setState({ error: null })}
        />
      );
    }
    return this.props.children;
  }
}
