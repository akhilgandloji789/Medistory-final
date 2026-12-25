/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cobalt: '#1525A8',
        'cobalt-deep': '#101E8E',
        ink: '#0D165E',
        'primary-navy': '#0D165E',
        'secondary-navy': '#1525A8',
        'soft-lavender': '#ECE6CC',
        'pale-lavender': '#FBF8EC',
        'lavender-accent': '#1525A8',
        'warm-canvas': '#F6F2DF',
        parchment: '#F6F2DF',
        'parchment-elevated': '#FBF8EC',
        'parchment-recessed': '#ECE6CC',
        highlight: '#FDE68A',
        'soft-yellow': '#FDE68A',
        sage: '#0F6B52',
        'muted-slate': '#3F4470',
        'warm-border': 'rgba(13, 22, 94, 0.16)',
        'alert-red': '#B91C1C',
        'success-green': '#0F6B52',
        review: '#B45309',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Instrument Serif"', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        soft: '0 1px 0 rgba(13, 22, 94, 0.16)',
        card: '0 0 0 1px rgba(13, 22, 94, 0.16)',
        pill: '0 0 0 1px rgba(13, 22, 94, 0.16)',
      },
      borderRadius: {
        ios: '5px',
        card: '6px',
        panel: '6px',
        device: '6px',
      },
    },
  },
  plugins: [],
}
