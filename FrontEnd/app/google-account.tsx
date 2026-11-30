import GoogleAccountTab from '../src/components/GoogleAccountTab';
import { Redirect } from 'expo-router';
import { usesCoolifyAccounts } from '../src/services/coolifyAccount';

export default function GoogleAccountRoute() {
  return usesCoolifyAccounts ? <Redirect href="/login" /> : <GoogleAccountTab />;
}
