/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Royal Ultramarine (#1525A8) + Butter-Cream (#F6F2DF) Editorial Theme
        'primary-navy': '#1525A8',
        'secondary-navy': '#1D30C2',
        'deep-cobalt': '#0E1978',
        'soft-lavender': '#E8E3CC',
        'pale-lavender': '#EFEAD5',
        'lavender-accent': '#1525A8',
        'warm-canvas': '#F6F2DF',
        'butter-cream': '#F6F2DF',
        'cream-surface': '#FFFDF5',
        'soft-yellow': '#F3E5A8',
        sage: '#B7CEBF',
        ink: '#11163A',
        'muted-slate': '#535775',
        'warm-border': '#DCD5B9',
        'alert-red': '#B91C1C',
        'crimson-nerve': '#DC2626',
        'success-green': '#1F6B4B',
      },
      fontFamily: {
        sans: ['Inter', 'Manrope', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Manrope', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['Georgia', 'Cambria', 'Times New Roman', 'serif'],
      },
      boxShadow: {
        soft: '0 14px 36px -18px rgba(17, 22, 58, 0.22)',
        card: '0 6px 20px -10px rgba(21, 37, 168, 0.12)',
        pill: '0 6px 16px -4px rgba(21, 37, 168, 0.30)',
      },
      borderRadius: {
        ios: '14px',
        card: '20px',
        panel: '24px',
        device: '32px',
      },
    },
  },
  plugins: [],
}
