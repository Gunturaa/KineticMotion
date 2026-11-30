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
      message: error?.message || 'Unexpected application error.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            display: 'grid',
            placeItems: 'center',
            padding: '24px',
            background: '#08080b',
            color: '#f5f4f0',
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          }}
        >
          <div
            style={{
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              borderRadius: '14px',
              background: '#121218',
              border: '1px solid #262634',
              display: 'grid',
              gap: '12px',
            }}
          >
            <strong style={{ fontSize: '18px' }}>Terjadi kesalahan di Studio</strong>
            <p style={{ margin: 0, fontSize: '13px', color: '#a3a1ad', lineHeight: 1.5 }}>
              {this.state.message}
            </p>
            <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  minHeight: '40px',
                  padding: '0 16px',
                  borderRadius: '9px',
                  border: '1px solid #c92d14',
                  background: '#c92d14',
                  color: '#ffffff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                style={{
                  minHeight: '40px',
                  padding: '0 14px',
                  borderRadius: '9px',
                  border: '1px solid #3a3a4d',
                  background: 'transparent',
                  color: '#f5f4f0',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Coba Lanjutkan
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
