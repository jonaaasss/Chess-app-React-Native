// Loaded with `node -r scripts/eval/hook.js`: the app's React Native modules
// are swapped for small stubs, so the generation code (pure TypeScript) runs
// under Node for the evaluation.
const Module = require('module');
const path = require('path');
const stubs = {
  '@react-native-async-storage/async-storage': path.join(__dirname, 'stubs', 'asyncStorage.js'),
  'expo-file-system/legacy': path.join(__dirname, 'stubs', 'empty.js'),
  'expo-sqlite': path.join(__dirname, 'stubs', 'empty.js'),
  'react-native': path.join(__dirname, 'stubs', 'empty.js')
};
const original = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (stubs[request]) return stubs[request];
  return original.call(this, request, parent, ...rest);
};
