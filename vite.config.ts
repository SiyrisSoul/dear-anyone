import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  // Only the journal and the listening edition have pages. Missing URLs should return 404.
  appType: 'mpa',
  // This is a single-page film. Ship its small stylesheet in the document
  // so the very first frame never waits for a second network round trip.
  plugins: [{
    name: 'inline-journal-styles',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        return html.replace(/<link rel="stylesheet"[^>]+href="\/([^"]+\.css)"[^>]*>/g, (link, file) => {
          const style = context.bundle?.[file];
          if (style?.type !== 'asset' || typeof style.source !== 'string') return link;
          return '<style>' + style.source + '</style>';
        });
      },
    },
  }],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  preview: {
    port: 4173,
    host: true,
  },
});
