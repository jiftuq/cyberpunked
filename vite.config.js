import { defineConfig } from 'vite';

/** Folds the script, styles and fonts into index.html, so the game is one file you can double-click. */
const singleFile = () => ({
  name: 'single-file',
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = bundle['index.html'];
    let html = page.source;
    for (const [name, file] of Object.entries(bundle)) {
      if (file === page) continue;
      const tag = new RegExp(`\\s*<(script|link)[^>]*(src|href)="[^"]*${name}"[^>]*>(</script>)?`);
      if (name.endsWith('.js')) {
        html = html.replace(tag, '');
        html = html.replace('</body>', () => `<script type="module">${file.code.replaceAll('</script', '<\\/script')}</script>\n</body>`);
      } else if (name.endsWith('.css')) {
        html = html.replace(tag, () => `\n  <style>${file.source}</style>`);
      } else continue;
      delete bundle[name];
    }
    page.source = html;
  },
});

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    // Relative URLs, so the build runs from any folder.
    base: './',
    plugins: single ? [singleFile()] : [],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 900,
      outDir: single ? 'dist-single' : 'dist',
      ...(single && { assetsInlineLimit: Infinity, modulePreload: false }),
    },
  };
});
