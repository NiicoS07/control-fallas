/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    turbo: {
      // desactiva transformaciones raras de CSS con Turbopack
      rules: {},
    },
  },
};

export default nextConfig;
