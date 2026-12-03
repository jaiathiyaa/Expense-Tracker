const { withAndroidManifest } = require('@expo/config-plugins');

function withIncomingSms(config) {
  return withAndroidManifest(config, async (manifestConfig) => {
    const androidManifest = manifestConfig.modResults.manifest;

    // 1. Ensure android.permission.RECEIVE_SMS is present
    if (!androidManifest['uses-permission']) {
      androidManifest['uses-permission'] = [];
    }

    const hasReceiveSms = androidManifest['uses-permission'].some(
      (p) => p.$?.['android:name'] === 'android.permission.RECEIVE_SMS'
    );

    if (!hasReceiveSms) {
      androidManifest['uses-permission'].push({
        $: {
          'android:name': 'android.permission.RECEIVE_SMS',
        },
      });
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

    return manifestConfig;
  });
}

module.exports = withIncomingSms;
