export default defineNitroConfig({
  preset: "vercel",
  inlineDynamicImports: true,
  traceDeps: ["firebase-admin", "@google-cloud/firestore", "@grpc/grpc-js", "@opentelemetry/api"],
  traceDeps: [
    "firebase-admin",
    "@google-cloud/firestore",
    "@grpc/grpc-js",
    "@opentelemetry/api",
  ],
  publicAssets: [
    {
      baseURL: "/",
      dir: "./dist/client",
    },
  ],
  handlers: [
    {
      route: "/**",
      handler: "./dist/server/server.js",
    },
  ],
});
