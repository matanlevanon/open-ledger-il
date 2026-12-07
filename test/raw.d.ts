// Vite `?raw` imports, used by test/scheduled.test.ts to read wrangler.toml.
declare module '*?raw' {
  const content: string;
  export default content;
}

// Vite `import.meta.glob`, used by test/modules/businesses/brand-profile-readers.test.ts to scan src/.
interface ImportMeta {
  glob(pattern: string, options: { query: string; import: string; eager: true }): Record<string, unknown>;
}
