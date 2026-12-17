import { Text, View, StyleSheet } from 'react-native';
import { useThemeColors } from '../theme/theme';
import { checkoutAmounts, money, type CheckoutTerms } from '../utils/marketShop';

type BillProps = {
  subtotal:number; charges?:CheckoutTerms; exempt?:boolean; savings?:number; units?:number; receiptTotal?:number;
};

export function CheckoutBill({ subtotal, charges, exempt, savings = 0, units, receiptTotal }: BillProps) {
  const c = useThemeColors();
  const bill = checkoutAmounts(subtotal, charges);
  const row = (label:string, amount:string, discount = false) => <View style={styles.row}>
    <Text style={[styles.name, { color:c.textSecondary }]}>{label}</Text>
    <Text style={[styles.value, { color:discount ? c.accent : c.text }]}>{amount}</Text>
  </View>;
  return <View style={styles.list}>
    {row(savings ? 'Before discounts' : units ? 'Items (' + units + ')' : 'Item subtotal', money(subtotal+savings))}
    {savings > 0 && row('Price drops', '−' + money(savings), true)}
    {row(exempt && !bill.tax ? 'GST (exempt)' : 'GST added', money(bill.tax))}
    {row('Delivery charge', money(bill.delivery))}
    {row('Handling fee', money(bill.handling))}
    <View style={[styles.row, styles.total, { borderColor:c.border }]}>
      <Text style={[styles.name, styles.strong, { color:c.text }]}>{receiptTotal == null && !charges?.online_payment ? 'Pay on delivery' : 'Order total'}</Text>
      <Text accessibilityLiveRegion="polite" style={[styles.value,styles.strong,{ color:c.text, fontSize:20 }]}>
        {money(receiptTotal ?? bill.total)}
      </Text>
    </View>
    {receiptTotal == null && <Text style={{ color:bill.remaining ? c.danger : c.textSecondary, fontSize:14, lineHeight:20 }}>
      {!bill.minimum ? 'No minimum order value' : 'Minimum order ' + money(bill.minimum) +
        (bill.remaining ? ' · Add ' + money(bill.remaining) + ' more' : ' · Met')}
    </Text>}
  </View>;
}

const styles = StyleSheet.create({
  list:{ gap:9 },
  row:{ flexDirection:'row', gap:10, alignItems:'center' },
  name:{ flex:1, fontSize:14, lineHeight:20 },
  value:{ fontSize:14, fontVariant:['tabular-nums'], maxWidth:'56%' },
  total:{ borderTopWidth:1, paddingTop:12, marginTop:4 },
  strong:{ fontWeight:'800', fontSize:16, lineHeight:26 },
});
