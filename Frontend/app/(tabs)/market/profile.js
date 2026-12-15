import { Redirect } from 'expo-router';
import GuestMarketAccess from '../../../src/components/GuestMarketAccess';
import useAppStore from '../../../src/store/useAppStore';

export default function MarketProfile() {
  const signedIn = useAppStore(state => state.isAuthenticated);
  return signedIn ? <Redirect href={{ pathname:'/settings', params:{ section:'account' } }} /> : <GuestMarketAccess profile />;
}
