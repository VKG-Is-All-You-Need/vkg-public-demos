// Keep this entry free of WebGL dependencies for non-3D pages.
export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
