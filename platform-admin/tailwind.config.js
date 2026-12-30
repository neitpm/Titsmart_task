/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        xd: {
          primary: '#932616',
          'primary-hover': '#781D10',
          'primary-soft': '#FFEDE9',
          'on-soft': '#660700',
          secondary: '#2D4A6E',
          'secondary-soft': '#EAF1FF',
          'on-secondary': '#113154',
          surface: '#F3F4F6',
          card: '#FFFFFF',
          subtle: '#F9FAFB',
          border: '#D4D4D8',
          divider: '#E4E4E7',
          ink: '#18181B',
          muted: '#52525B',
          success: '#15803D',
          'success-soft': '#DCFCE7',
          warning: '#B45309',
          'warning-soft': '#FEF3C7',
          danger: '#BA1A1A',
          'danger-soft': '#FFDAD6',
        },
      },
      fontFamily: {
        display: ['"Red Hat Display"', 'system-ui', 'sans-serif'],
        headline: ['"Red Hat Display"', 'system-ui', 'sans-serif'],
        sans: ['"Reddit Sans"', 'system-ui', 'sans-serif'],
        body: ['"Reddit Sans"', 'system-ui', 'sans-serif'],
        mono: ['"Reddit Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
