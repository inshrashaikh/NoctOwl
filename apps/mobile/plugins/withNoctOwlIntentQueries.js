const { withAndroidManifest, createRunOncePlugin } = require('expo/config-plugins');

const INTENT_QUERIES = [
  {
    action: 'android.intent.action.VIEW',
    scheme: 'tel',
  },
  {
    action: 'android.intent.action.DIAL',
    scheme: 'tel',
  },
  {
    action: 'android.intent.action.VIEW',
    scheme: 'sms',
  },
  {
    action: 'android.intent.action.SENDTO',
    scheme: 'smsto',
  },
];

function hasIntentQuery(queries, action, scheme) {
  return queries.some((entry) => {
    const entryAction = entry?.intent?.[0]?.action?.[0]?.$?.['android:name'];
    const entryScheme = entry?.intent?.[0]?.data?.[0]?.$?.['android:scheme'];
    return entryAction === action && entryScheme === scheme;
  });
}

const withNoctOwlIntentQueries = (config) => {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    manifest.queries = manifest.queries || [];

    for (const item of INTENT_QUERIES) {
      if (!hasIntentQuery(manifest.queries, item.action, item.scheme)) {
        manifest.queries.push({
          intent: [
            {
              action: [{ $: { 'android:name': item.action } }],
              data: [{ $: { 'android:scheme': item.scheme } }],
            },
          ],
        });
      }
    }

    return modConfig;
  });
};

module.exports = createRunOncePlugin(
  withNoctOwlIntentQueries,
  'with-noctowl-intent-queries',
  '1.0.0',
);
