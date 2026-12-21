// Same theme as the inline `tailwind.config` in static/index.html (kept there for the CDN fallback).
module.exports = {
  darkMode: 'class',
  content: ['../static/app.js', '../static/index.html'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
        digital: ['"Share Tech Mono"', '"JetBrains Mono"', 'monospace'],
      },
      colors: {
        gym: {
          950: '#06090e',
          900: '#0c121d',
          850: '#111927',
          800: '#172234',
          700: '#23334d',
          accent: '#10b981',
          accentHover: '#059669',
          neon: '#38bdf8',
          warn: '#f59e0b',
          danger: '#ef4444'
        },
        neu: {
          bg: '#dde2e8',
          surface: '#dde2e8',
          inset: '#d6dce3',
          dark: '#1a1c1e',
          lcd: '#abb39e',
        }
      }
    }
  }
};
