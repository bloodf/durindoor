import path from "node:path";
import { fileURLToPath } from "node:url";

const storybookDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(storybookDir, "..");

/**
 * Durin DS Storybook — @storybook/react-vite (NOT the Next.js framework).
 * Essentials addons ship in Storybook 10 core, so `addons` stays empty.
 * `staticDirs` serves public/ so /fonts/Inter-*.woff2 resolves in previews.
 *
 * @type {import("@storybook/react-vite").StorybookConfig}
 */
const config = {
  stories: [
    "../src/shared/ui/**/*.stories.@(js|jsx|ts|tsx)",
    "../src/shared/components/**/*.stories.@(js|jsx|ts|tsx)",
    "../src/app/**/*.stories.@(js|jsx|ts|tsx)",
  ],
  addons: [],
  framework: {
    name: "@storybook/react-vite",
    options: {},
  },
  staticDirs: ["../public", { from: "../node_modules/monaco-editor/min/vs", to: "/monaco/vs" }],
  viteFinal: async (viteConfig) => {
    const { mergeConfig, transformWithEsbuild } = await import("vite");
    // Automatic JSX runtime — without this plugin the preview pipeline falls
    // back to esbuild's classic transform (`React.createElement`) and every
    // story throws "React is not defined" at runtime.
    const { default: react } = await import("@vitejs/plugin-react");
    const { createProviderMetadataPlugin } = await import("./provider-metadata.mjs");
    const providerMetadata = await createProviderMetadataPlugin(projectRoot);
    return mergeConfig(viteConfig, {
      // `staticDirs` is the single owner of public/ and /monaco/vs. The Vite
      // preview build runs concurrently with Storybook's own static copy and
      // would otherwise copy `<root>/public` into the same outDir, so two
      // writers race on every public subdirectory: `fs/promises cp` mkdirs a
      // subdirectory non-recursively and throws EEXIST when Vite's copyDir
      // created it first. Disabling Vite's publicDir leaves one producer.
      publicDir: false,
      define: { "process.env.NEXT_PUBLIC_CLOUD_URL": JSON.stringify("https://cloud.example.test") },
      plugins: [
        // Non-switch Storybook runtime shims retained after retiring the V5
        // review boundary plugins:
        // - cjs-shared-constants converts CommonJS shared constant modules to
        //   ESM for Vite dev and build consumption in Storybook.
        // - storybook-review-assign intercepts full-page window.location
        //   redirects via .storybook/review-runtime.js so play tests stay
        //   inside the preview iframe.
        {
          name: "cjs-shared-constants",
          enforce: "pre",
          transform(source, id) {
            if (!id.startsWith(`${projectRoot}/src/`) || !/\/shared\/constants\/(?:mitmToolHosts|coworkPlugins)\.js$/.test(id)) {
              return null;
            }
            const code = source.replace(/module\.exports = \{([^}]+)\};?/, "export { $1 };");
            return code === source ? null : { code, map: null };
          },
        },
        {
          name: "storybook-review-assign",
          enforce: "pre",
          transform(source, id) {
            if (!id.startsWith(`${projectRoot}/src/`) || !/\/(?:Header\.js|login\/page\.js|profile\/page\.js)$/.test(id)) {
              return null;
            }
            let code = source
              .replace(/window\.location\.assign\(([^;\n]+)\)/g, "reviewAssign($1)")
              .replace(/window\.location\.href\s*=\s*([^;\n]+)/g, "reviewAssign($1)");
            if (code === source) return null;
            code = `import { reviewAssign } from ${JSON.stringify(path.join(storybookDir, "review-runtime.js"))};\n` + code;
            return { code, map: null };
          },
        },
        {
          name: "production-jsx",
        enforce: "pre",
        async transform(source, id) {
          if (!id.startsWith(`${projectRoot}/src/`) || !id.endsWith(".js")) return null;
          return transformWithEsbuild(source, id, { loader: "jsx", jsx: "automatic" });
        },
      }, {
        name: "storybook-idle-highlights",
        enforce: "pre",
        transform(source, id) {
          if (!/\/storybook\/dist\/(?:preview\/runtime|csf\/index)\.js$/.test(id)) return null;
          // Storybook 10 observes every story mutation even with no highlights.
          // React Flow's measured-node commit then re-registers a BODY resize
          // observer during resize delivery, producing a WebKit loop error.
          // Clear prior highlights, but do not watch mutations while idle.
          // Active highlights retain the upstream observer and cleanup paths.
          const marker = "elements.set(mapElements(value));\n    let observer = new MutationObserver";
          if (source.split(marker).length !== 2) {
            throw new Error(`Review the Storybook idle-highlight workaround after updating ${id}`);
          }
          return {
            code: source.replace(marker, "elements.set(mapElements(value));\n    if (value.length === 0) return;\n    let observer = new MutationObserver"),
            map: null,
          };
        },
      }, providerMetadata, react()],
      optimizeDeps: { esbuildOptions: { loader: { ".js": "jsx" } } },
      build: {
        commonjsOptions: {
          include: [/node_modules/, /src\/shared\/constants\/(mitmToolHosts|coworkPlugins)\.js$/],
        },
      },
      resolve: {
        alias: {
          // Mirror jsconfig.json ("@/*" -> "./src/*").
          "@": path.resolve(projectRoot, "src"),
          // Production client components may use these Next entry points. The
          // adapters are local Storybook boundaries, never production mocks.
          "next/navigation": path.resolve(storybookDir, "next-navigation.js"),
          "next/image": path.resolve(storybookDir, "next-image.jsx"),
          "next/link": path.resolve(storybookDir, "next-link.jsx"),
          "open-sse": path.resolve(projectRoot, "open-sse"),
        },
      },
      css: {
        // Make Vite pick up the project PostCSS config (Tailwind v4 via
        // @tailwindcss/postcss) explicitly from the worktree root.
        postcss: projectRoot,
      },
    });
  },
};

export default config;
