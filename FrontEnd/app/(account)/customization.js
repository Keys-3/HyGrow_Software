import { Redirect } from 'expo-router';

export default function CustomizationRedirect() {
  return <Redirect href={{ pathname: '/settings', params: { section: 'sensors' } }} />;
}
