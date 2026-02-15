import { defineConfig, presetUno, presetAttributify } from 'unocss'

export default defineConfig({
  presets: [
    presetUno(),
    presetAttributify(),
  ],
  theme: {
    colors: {
      bg: 'var(--af-bg-body)',
      'bg-secondary': 'var(--af-bg-layer-2)',
      'bg-card': 'var(--af-bg-layer-2)',
      'bg-white': 'var(--af-bg-elevated)',
      border: 'var(--af-border-soft-20)',
      'border-hover': 'var(--af-border-soft-24)',
      'text-main': 'var(--af-text-main)',
      'text-sub': 'var(--af-text-sub)',
      'text-light': 'var(--af-text-sub)',
      brand: 'var(--af-brand)',
      'brand-dark': 'var(--af-brand-dark)',
      'brand-soft': 'var(--af-brand-soft)',
      'header-bg': 'var(--af-bg-body)',
      'header-text': 'var(--af-header-text)',
      'nav-bg': 'var(--af-bg-layer-2)',
    },
    boxShadow: {
      sm: 'var(--af-shadow-sm)',
      md: 'var(--af-shadow-md)',
    },
    borderRadius: {
      DEFAULT: '8px',
      lg: '12px',
    },
  },
  preflights: [
    {
      getCSS: () => `
        :root {
          font-family: 'Inter', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
          line-height: 1.5;
          font-synthesis: none;
          text-rendering: optimizeLegibility;
          -webkit-font-smoothing: antialiased;
        }

        body {
          margin: 0;
          min-width: 320px;
          background-color: var(--af-bg-body);
          color: var(--af-text-main);
          overflow-x: hidden;
        }

        ::-webkit-scrollbar {
          width: 8px;
          height: 8px;
        }

        ::-webkit-scrollbar-track {
          background: var(--af-scroll-track);
        }

        ::-webkit-scrollbar-thumb {
          background: var(--af-scroll-thumb);
          border-radius: 4px;
        }

        ::-webkit-scrollbar-thumb:hover {
          background: var(--af-scroll-thumb-hover);
        }

        .fade-enter-active,
        .fade-leave-active {
          transition: opacity 0.2s ease;
        }

        .fade-enter-from,
        .fade-leave-to {
          opacity: 0;
        }

        *:where(:not(.card-base):not(.anime-card-shell)) {
          border-color: transparent !important;
        }
      `,
    },
  ],
  shortcuts: [
    {
      'btn-primary': 'bg-brand text-white px-4 py-2 rounded hover:bg-brand-dark transition',
      'input-base': 'bg-white/10 border border-transparent text-white rounded px-4 py-2 focus:bg-black/40 focus:border-brand transition outline-none',
      'container-base': 'max-w-1200px mx-auto px-4',
      'card-base': 'rounded shadow-sm overflow-hidden border border-[var(--af-card-border)] bg-[var(--af-bg-layer-2)] [background-image:var(--af-card-gradient)] [background-repeat:no-repeat] [background-size:cover]',

      // Flex Utilities
      'flex-center': 'flex items-center justify-center',
      'flex-flow-col': 'flex-col flex-wrap',
      'flex-flow-row': 'flex-row flex-wrap',

      // Absolute Positioning
      'absolute-rb': 'absolute right-0 bottom-0',
      'absolute-rt': 'absolute right-0 top-0',
      'absolute-lb': 'absolute left-0 bottom-0',
      'absolute-lt': 'absolute left-0 top-0',
      'absolute-fill': 'absolute left-0 top-0 bottom-0 right-0',
      'absolute-center': 'absolute left-50% top-50% -translate-x-50% -translate-y-50%',
      'absolute-x-center': 'absolute left-50% -translate-x-50%',
      'absolute-y-center': 'absolute top-50% -translate-y-50%',

      // Fixed Positioning
      'fixed-rb': 'fixed right-0 bottom-0',
      'fixed-rt': 'fixed right-0 top-0',
      'fixed-lb': 'fixed left-0 bottom-0',
      'fixed-lt': 'fixed left-0 top-0',
      'fixed-fill': 'fixed left-0 top-0 bottom-0 right-0',
      'fixed-center': 'fixed left-50% top-50% -translate-x-50% -translate-y-50%',
      'fixed-x-center': 'fixed left-50% -translate-x-50%',
      'fixed-y-center': 'fixed top-50% -translate-y-50%',

    },
    [/^w-(.*)v$/, ([, d]) => `w-${d}vw`],
    [/^w-(.*)p$/, ([, d]) => `w-${d}%`],
    [/^h-(.*)v$/, ([, d]) => `h-${d}vh`],
    [/^h-(.*)p$/, ([, d]) => `h-${d}%`],
    [/^wh-(.*)$/, ([, d]) => `w-${d} h-${d}`],
    [/^wh-(.*)v$/, ([, d]) => `w-${d}vw h-${d}vh`],
    [/^absolute-rb-(.*)$/, ([, d]) => `absolute right-${d} bottom-${d}`],
    [/^absolute-rt-(.*)$/, ([, d]) => `absolute right-${d} top-${d}`],
    [/^absolute-lb-(.*)$/, ([, d]) => `absolute left-${d} bottom-${d}`],
    [/^absolute-lt-(.*)$/, ([, d]) => `absolute left-${d} top-${d}`],
    [/^fixed-rb-(.*)$/, ([, d]) => `fixed right-${d} bottom-${d}`],
    [/^fixed-rt-(.*)$/, ([, d]) => `fixed right-${d} top-${d}`],
    [/^fixed-lb-(.*)$/, ([, d]) => `fixed left-${d} bottom-${d}`],
    [/^fixed-lt-(.*)$/, ([, d]) => `fixed left-${d} top-${d}`],
  ],
})
