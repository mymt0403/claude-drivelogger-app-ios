const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// 市区町村の境界データを、アプリに含める。
config.resolver.assetExts.push('bin');
// Expo Go の試用モードで使う、架空の記録。
config.resolver.assetExts.push('dlbackup');

module.exports = config;
