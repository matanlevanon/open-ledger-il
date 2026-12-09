import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useT } from '../i18n';
import { btnPrimary, btnSecondary } from '../features/documents/ui';

/**
 * R69: one error boundary around the routed page. A render error shows a message in the page area,
 * and the sidebar and top bar keep working. Going to another page clears it.
 */
class Boundary extends Component<{ place: string; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('This page failed to render', error, info.componentStack);
  }

  componentDidUpdate(prev: { place: string }) {
    if (this.state.failed && prev.place !== this.props.place) this.setState({ failed: false });
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function PageFailed() {
  const t = useT();
  const navigate = useNavigate();
  // React Router counts the pages behind this one in history.state.idx. With none, Back goes home.
  const back = () => ((window.history.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate('/'));
  return (
    <div role="alert" className="mx-auto max-w-xl rounded-card border border-line bg-surface p-8 text-center">
      <h1 className="text-base font-semibold text-ink">{t('pageError.title')}</h1>
      <p className="mt-1 text-sm text-muted">{t('pageError.text')}</p>
      <div className="mt-4 flex justify-center gap-2">
        <button type="button" className={btnPrimary} onClick={() => window.location.reload()}>
          {t('pageError.reload')}
        </button>
        <button type="button" className={btnSecondary} onClick={back}>
          {t('common.back')}
        </button>
      </div>
    </div>
  );
}

export function PageErrorBoundary({ children }: { children: ReactNode }) {
  const { key } = useLocation();
  return (
    <Boundary place={key} fallback={<PageFailed />}>
      {children}
    </Boundary>
  );
}
