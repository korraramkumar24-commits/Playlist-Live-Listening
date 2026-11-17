import { Component } from 'react';
import { Link } from 'react-router-dom';
import Button from './Button';

export default class ErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Uncaught application render error', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="grid min-h-screen place-items-center bg-ink px-6 text-center text-white">
          <div>
            <h1 className="font-display text-3xl font-bold">That page missed a beat.</h1>
            <p className="mt-2 text-white/55">Try again or head back to your listening space.</p>
            <div className="mt-6 flex justify-center gap-3">
              <Button type="button" variant="outline" onClick={() => window.location.reload()}>
                Try again
              </Button>
              <Button as={Link} to="/discover">
                Back to discover
              </Button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
