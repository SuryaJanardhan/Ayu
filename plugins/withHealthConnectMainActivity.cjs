const { withMainActivity, withAndroidManifest } = require('@expo/config-plugins');

function addHealthConnectDelegateToMainActivity(src) {
  let out = src;

  if (!out.includes('import dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate')) {
    out = out.replace(
      /import android\.os\.Bundle/,
      'import android.os.Bundle\nimport dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate'
    );
    if (!out.includes('import dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate')) {
      out = out.replace(
        /class MainActivity/,
        'import android.os.Bundle\nimport dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate\n\nclass MainActivity'
      );
    }
  }

  if (!out.includes('HealthConnectPermissionDelegate.setPermissionDelegate(this)')) {
    if (out.includes('super.onCreate(null)')) {
      out = out.replace(
        'super.onCreate(null)',
        'super.onCreate(null)\n    HealthConnectPermissionDelegate.setPermissionDelegate(this)'
      );
    } else if (out.includes('super.onCreate(savedInstanceState)')) {
      out = out.replace(
        'super.onCreate(savedInstanceState)',
        'super.onCreate(savedInstanceState)\n    HealthConnectPermissionDelegate.setPermissionDelegate(this)'
      );
    } else {
      out = out.replace(
        /override fun getMainComponentName\(\): String = "main"/,
        `override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(savedInstanceState)\n    HealthConnectPermissionDelegate.setPermissionDelegate(this)\n  }\n\n  override fun getMainComponentName(): String = "main"`
      );
    }
  }

  return out;
}

module.exports = function withHealthConnectMainActivity(config) {
  config = withMainActivity(config, (mod) => {
    mod.modResults.contents = addHealthConnectDelegateToMainActivity(mod.modResults.contents);
    return mod;
  });

  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const mainActivity = manifest.application?.[0]?.activity?.[0];
    if (mainActivity) {
      mainActivity['intent-filter'] = mainActivity['intent-filter'] || [];
      const hasPermissionUsage = mainActivity['intent-filter'].some((f) =>
        f.action?.some((a) => a.$?.['android:name'] === 'android.intent.action.VIEW_PERMISSION_USAGE')
      );
      if (!hasPermissionUsage) {
        mainActivity['intent-filter'].push({
          action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
          category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
        });
      }
    }
    return mod;
  });

  return config;
};
