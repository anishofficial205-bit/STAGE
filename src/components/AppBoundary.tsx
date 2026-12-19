import { Component, type ReactNode } from 'react';

/** If the app itself fails, say so and offer a way back, instead of an empty page. */
export class AppBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('Manch failed to render:', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app-failed" role="alert">
        <h1>Something went wrong</h1>
        <p>Your projects are saved in this browser. Reload to carry on.</p>
        <button className="btn btn--primary" onClick={() => window.location.reload()}>
          Reload Manch
        </button>
      </div>
    );
  }
}
