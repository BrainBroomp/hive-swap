// Eagerly import all 46 bee face icons. Vite inlines them as data URLs in the
// single-file build, so the app works from a local file with no network.
const modules = import.meta.glob('../assets/bees/faces-*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export const BEE_ICON: Record<string, string> = {};
for (const [path, url] of Object.entries(modules)) {
  const m = /faces-(.+)\.webp$/.exec(path);
  if (m) BEE_ICON[m[1]] = url;
}
