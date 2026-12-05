/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{html,ts}'],
  darkMode: 'class',
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        oja: {
          DEFAULT: 'var(--orange)',
          deep: 'var(--orange-deep)',
          soft: 'var(--orange-soft)',
          ink: 'var(--ink)',
          muted: 'var(--muted)',
          page: 'var(--page)',
          ground: 'var(--ground)',
          surface: 'var(--surface-solid)',
          peach: 'var(--peach)',
          chalk: 'var(--chalk)',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Segoe UI', 'sans-serif'],
        display: ['Syne', '"Plus Jakarta Sans"', 'sans-serif'],
      },
      boxShadow: {
        line: 'inset 0 0 0 1px var(--line)',
      },
    },
  },
  plugins: [],
};
