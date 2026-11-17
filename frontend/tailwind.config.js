/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#100d16',
        panel: '#191421',
        muted: '#a49aad',
        accent: '#f472b6',
        violet: '#a78bfa',
        pink: '#f472b6',
        surface: {
          DEFAULT: '#191421',
          raised: '#211b2c',
          subtle: '#15111c',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Manrope', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 40px rgba(244, 114, 182, .16)',
      },
    },
  },
  plugins: [],
};
