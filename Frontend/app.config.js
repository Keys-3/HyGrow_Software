const googleOAuth = require('./googleOAuth.json');

module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND === 'postgres') return config;

  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() || googleOAuth.iosClientId;
  const suffix = '.apps.googleusercontent.com';
  if (!/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) return config;

  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ['@react-native-google-signin/google-signin', {
        iosUrlScheme: 'com.googleusercontent.apps.' + clientId.slice(0, -suffix.length),
      }],
    ],
  };
};
