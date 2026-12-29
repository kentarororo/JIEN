const { getDefaultConfig } = require('expo/metro-config');
const expo = require(getDefaultConfig(require('node:path').resolve(__dirname, '..')).transformer.babelTransformerPath);

module.exports = {
  ...expo,
  transform(args) {
    return expo.transform(args.filename.endsWith('.md')
      ? { ...args, src: 'module.exports = ' + JSON.stringify(args.src) + ';' }
      : args);
  },
};
