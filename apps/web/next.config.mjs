/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  transpilePackages: ["@control-fallas/realtime-server"],
  experimental: {
    instrumentationHook: true,
    turbo: {

      rules: {},
    },
  },
};

export default nextConfig;
