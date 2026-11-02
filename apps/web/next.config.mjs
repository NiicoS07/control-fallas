/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // El socket usa '/socket.io/' con barra final: sin esto Next la redirige (308).
  skipTrailingSlashRedirect: true,
  // Solo en desarrollo: reenvía el tiempo real al worker local para que web,
  // escritorio y móvil lo vean bajo el mismo origen que la API, igual que
  // hace nginx en producción (sin CORS ni puerto aparte).
  async rewrites() {
    if (process.env.NODE_ENV === "production") return [];
    const target = process.env.DEV_REALTIME_TARGET || "http://localhost:3002";
    return [
      { source: "/socket.io/:path*", destination: `${target}/socket.io/:path*` },
      { source: "/socket.io", destination: `${target}/socket.io/` },
      { source: "/realtime/config", destination: `${target}/realtime/config` },
    ];
  },
  transpilePackages: ["@control-fallas/realtime-server"],
  experimental: {
    instrumentationHook: true,
    turbo: {

      rules: {},
    },
  },
};

export default nextConfig;
