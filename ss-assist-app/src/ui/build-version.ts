// vite.config.ts writes the version into the build. A test has none.
declare const __ASSIST_VERSION__: string;

export const BUILD_VERSION: string = typeof __ASSIST_VERSION__ === "string" ? __ASSIST_VERSION__ : "not known";
