import { Redirect } from 'expo-router';

export default function AnalyticsRedirect() {
  return <Redirect href={{ pathname: '/plants', params: { view: 'trends' } }} />;
}
