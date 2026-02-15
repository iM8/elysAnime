import { defineConfig, presetUno, presetAttributify } from 'unocss'

export default defineConfig({
  presets: [
    presetUno(),
    presetAttributify(),
  ],
  theme: {
    colors: {
      brand: '#2563eb',
      ink: '#0f172a',
      surface: '#f8fafc',
      line: '#e2e8f0',
      muted: '#64748b',
      success: '#16a34a',
      warning: '#ca8a04',
      danger: '#dc2626',
    },
    borderRadius: {
      card: '14px',
    },
    boxShadow: {
      card: '0 10px 25px rgba(15, 23, 42, 0.06)',
    },
  },
  shortcuts: {
    'af-card': 'rounded-card border border-line bg-white shadow-card',
    'af-btn': 'inline-flex items-center justify-center rounded-lg border border-brand bg-brand px-3 py-2 text-sm font-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50',
    'af-btn-ghost': 'inline-flex items-center justify-center rounded-lg border border-line bg-white px-3 py-2 text-sm font-600 text-ink transition hover:border-brand hover:text-brand',
    'af-input': 'h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none transition focus:border-brand',
    'af-select': 'h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none transition focus:border-brand',
  },
})
