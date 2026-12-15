export default defineNitroConfig({
  preset: "vercel",
  traceDeps: [
    "firebase-admin",
    "@google-cloud/firestore",
    "@grpc/grpc-js",
    "@opentelemetry/api",
    "@google/genai",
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
