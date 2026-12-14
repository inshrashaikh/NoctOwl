const { expo } = require('./app.json');

// The LAN preview build talks to the local API over plain HTTP. Keep Android's
// secure-by-default HTTPS policy for production and every other build.
const isProdHttps = process.env.NOCTOWL_PROD_HTTPS === 'true';
const enableLanCleartext =
  !isProdHttps && process.env.NOCTOWL_LAN_CLEARTEXT === '1';

module.exports = {
  expo: {
    ...expo,
    android: {
      ...(expo.android || {}),
      allowBackup: false,
    },
    plugins: enableLanCleartext
      ? [
          ...expo.plugins,
          [
            'expo-build-properties',
            {
              android: {
                usesCleartextTraffic: true,
              },
            },
          ],
        ]
      : expo.plugins,
  },
};
