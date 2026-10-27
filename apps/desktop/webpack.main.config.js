const path = require('path');

module.exports = {
  target: 'electron-main',
  entry: {
    main: './src/main/main.ts',
    preload: './src/main/preload.ts',
  },
  output: {
    path: path.resolve(__dirname, 'dist/main'),
    filename: '[name].js',
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: 'ts-loader',
      },
    ],
  },
  resolve: {
    extensions: ['.ts', '.js'],
    alias: {
      // Resuelve a la carpeta fuente (no al symlink de node_modules), que
      // el loader de arriba sí procesa — igual que el alias del renderer.
      '@shared': path.resolve(__dirname, '../../packages/shared'),
    },
  },
  node: {
    __dirname: false,
    __filename: false,
  },
};
