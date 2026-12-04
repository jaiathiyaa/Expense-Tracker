const { withAndroidManifest } = require('@expo/config-plugins');

function withIncomingSms(config) {
  return withAndroidManifest(config, async (manifestConfig) => {
    const androidManifest = manifestConfig.modResults.manifest;

    // 1. Ensure android.permission.RECEIVE_SMS is present
    if (!androidManifest['uses-permission']) {
      androidManifest['uses-permission'] = [];
    }

    for (const permName of [
      'android.permission.RECEIVE_SMS',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ]) {
      const exists = androidManifest['uses-permission'].some(
        (p) => p.$?.['android:name'] === permName
      );
      if (!exists) {
        androidManifest['uses-permission'].push({
          $: { 'android:name': permName },
        });
      }
    }

    // 2. Ensure SmsReceiver is declared in <application>
    if (!androidManifest.application) {
      androidManifest.application = [{}];
    }
    const app = androidManifest.application[0];
    if (!app.receiver) {
      app.receiver = [];
    }

    const hasReceiver = app.receiver.some(
      (r) => r.$?.['android:name'] === '.SmsReceiver'
    );

    if (!hasReceiver) {
      app.receiver.push({
        $: {
          'android:name': '.SmsReceiver',
          'android:exported': 'true',
          'android:permission': 'android.permission.BROADCAST_SMS',
        },
        'intent-filter': [
          {
            $: {
              'android:priority': '999',
            },
            action: [
              {
                $: {
                  'android:name': 'android.provider.Telephony.SMS_RECEIVED',
                },
              },
            ],
          },
        ],
      });
    }

    const hasBootReceiver = app.receiver.some(
      (r) => r.$?.['android:name'] === '.BootCompletedReceiver'
    );

    if (!hasBootReceiver) {
      app.receiver.push({
        $: {
          'android:name': '.BootCompletedReceiver',
          'android:enabled': 'true',
          'android:exported': 'true',
        },
        'intent-filter': [
          {
            action: [
              { $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } },
              { $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } },
              { $: { 'android:name': 'android.intent.action.QUICKBOOT_POWERON' } },
              { $: { 'android:name': 'com.htc.intent.action.QUICKBOOT_POWERON' } },
            ],
          },
        ],
      });
    }

    return manifestConfig;
  });
}

module.exports = withIncomingSms;
