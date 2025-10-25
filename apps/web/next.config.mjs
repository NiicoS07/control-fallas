/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    turbo: {
      // desactiva transformaciones raras de CSS con Turbopack
      rules: {},
    },
  },
  async headers() {
    return [
      {
        // Permitir CORS para la app Desktop en desarrollo
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Credentials', value: 'true' },
          { key: 'Access-Control-Allow-Origin', value: '*' }, // En producción, cambiar a dominio específico
          { key: 'Access-Control-Allow-Methods', value: 'GET,DELETE,PATCH,POST,PUT' },
          { key: 'Access-Control-Allow-Headers', value: 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version' },
        ],
      },
    ];
  },
};

export default nextConfig;
