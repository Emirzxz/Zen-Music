/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#070709',
          900: '#0B0B0F',
          800: '#121218',
          700: '#1A1A23',
          600: '#242430',
          500: '#323242',
        },
        crimson: {
          DEFAULT: '#E11D48',
          400: '#FB7185',
          500: '#F43F5E',
          600: '#E11D48',
          700: '#BE123C',
          900: '#881337',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        glass: '0 12px 40px -8px rgba(0, 0, 0, 0.72)',
        crimson: '0 8px 30px -4px rgba(225, 29, 72, 0.38)',
      },
      keyframes: {
        'eq-1': {
          '0%, 100%': { transform: 'scaleY(0.28)' },
          '50%': { transform: 'scaleY(0.95)' },
        },
        'eq-2': {
          '0%, 100%': { transform: 'scaleY(0.85)' },
          '40%': { transform: 'scaleY(0.25)' },
          '80%': { transform: 'scaleY(1)' },
        },
        'eq-3': {
          '0%, 100%': { transform: 'scaleY(0.45)' },
          '35%': { transform: 'scaleY(1)' },
          '70%': { transform: 'scaleY(0.2)' },
        },
        'eq-4': {
          '0%, 100%': { transform: 'scaleY(0.7)' },
          '55%': { transform: 'scaleY(0.22)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'eq-1': 'eq-1 0.85s ease-in-out infinite',
        'eq-2': 'eq-2 0.72s ease-in-out infinite',
        'eq-3': 'eq-3 0.94s ease-in-out infinite',
        'eq-4': 'eq-4 0.78s ease-in-out infinite',
        shimmer: 'shimmer 1.8s linear infinite',
      },
    },
  },
  plugins: [],
};
