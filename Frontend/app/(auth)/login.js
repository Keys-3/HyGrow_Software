import { Redirect, useLocalSearchParams } from 'expo-router';
import AccountForm from '../../src/components/auth/AccountForm';

export default function SignIn() {
  const { mode } = useLocalSearchParams();
  return mode === 'signup' ? <Redirect href="/signup" /> : <AccountForm />;
}
