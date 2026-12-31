const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// 市区町村の境界データを、アプリに含める。
config.resolver.assetExts.push('bin');

module.exports = config;
