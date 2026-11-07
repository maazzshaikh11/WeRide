/**
 * Error boundary for the map overlays (spec D8): a throwing overlay must never
 * take the ride screen — or MapLibre itself — down. Renders nothing when a child
 * throws, and logs once so the failure is visible in a device log.
 */
import React from 'react';
import { recordError } from '../../services/mapDiagnostics';

interface Props {
  /** Shown when a child threw; defaults to nothing. */
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

interface State {
  failed: boolean;
}

export default class MapErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.warn('[map] overlay crashed, hiding it:', String(error), info.componentStack);
    recordError('overlay', error);
  }

  render(): React.ReactNode {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
