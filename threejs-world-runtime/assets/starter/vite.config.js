// NOHMR=1 npm run dev : a dev server that does not reload the page when a file changes.
// Use it for captures and tests while files are being edited, by you or by another agent.
export default {
  base: './',                                  // relative URLs: the build can be served from any folder
  server: { hmr: process.env.NOHMR ? false : undefined },
};
