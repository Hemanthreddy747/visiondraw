import { Component } from 'react'

export function FatalError({ error }) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? 'Unknown error')
  return (
    <div
      style={{
        minHeight: '100vh',
        padding: '40px 24px',
        background: '#f8f8fc',
        color: '#11111b',
        fontFamily: 'system-ui, sans-serif',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          maxWidth: 720,
          margin: '0 auto',
          padding: 28,
          background: '#fff',
          border: '1px solid #e6e6ef',
          borderRadius: 16,
        }}
      >
        <h1 style={{ margin: '0 0 12px', fontSize: 24 }}>VisionDraw hit an error</h1>
        <p style={{ margin: '0 0 16px', color: '#55556b' }}>
          The page did not load cleanly. Reload to pick up the latest code, or send this message to get it fixed.
        </p>
        <pre
          style={{
            margin: '0 0 20px',
            padding: 14,
            background: '#fff1f2',
            color: '#b91c1c',
            borderRadius: 8,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            fontSize: 13,
          }}
        >
          {message}
        </pre>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            padding: '10px 18px',
            border: 0,
            borderRadius: 8,
            background: '#5b5bd6',
            color: '#fff',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Reload page
        </button>
      </div>
    </div>
  )
}

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.error('VisionDraw render error:', error)
  }

  render() {
    return this.state.error ? <FatalError error={this.state.error} /> : this.props.children
  }
}
