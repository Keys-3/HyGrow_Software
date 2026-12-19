# Marketplace operations

## Selling produce

1. Verify your email. Open **Inventory** to record harvested stock or bring in a harvest from Plant Logs. Check the units and quantity.
2. Add a clear photo of the produce, its name and the price per unit. Keep it off the market until the details are ready. Publish it when you can fulfil orders.
3. Check **Orders** to confirm the quantity and delivery details. Mark each stage as it happens. A price or quantity change on a listing does not rewrite an earlier purchase.
4. To receive online payments, open **Settings → Payout account**. Contact the HyGrow operator to start onboarding. Complete the required checks with Razorpay. Submit the linked account ID issued for you, using the same email as your verified HyGrow account. Never send bank details or an OTP to support.
5. An administrator reviews your request. Changing the linked ID or your email requires a new review. Removing the account stops new online orders for your listings. It does not redirect money already in flight.

## Buying produce

Use **Settings → Payment methods** to save a preference. You can choose again at checkout. HyGrow stores the choice only. Razorpay handles the payment instruments. Cash on delivery remains available when online payments are off, on native apps, and for carts containing a grower without an approved payout account. New online payments use Standard Checkout on the website.

## Splitting the order

HyGrow calculates the split on the server from the current price and quantity in paise. The grower share is 80% of the checkout total. The remaining 20% goes to HyGrow for site maintenance and delivery handling. The current billing terms add no separate tax, delivery or handling charge. For ₹500 the split is ₹400 and ₹100 before provider fees. HyGrow groups mixed carts by grower and distributes rounding remainders deterministically so the total always balances. Earlier orders without a recorded split keep their original history.

Cash orders require manual settlement. After delivery, compare the collected amount with both shares in **Management → Orders**. Record reconciliation only after the actual settlement. This action creates an audit entry and moves no money. A captured online payment and a successful transfer are separate events. A processed transfer is not confirmation of a bank deposit.

## Enable online payments

1. Leave `HYGROW_RAZORPAY_ROUTE_ENABLED=false` until HyGrow owns the primary merchant account and Razorpay has enabled Route. Review the [eligibility and fees](https://razorpay.com/docs/payments/route/faqs) with Razorpay before committing to launch. Do not use a personal or unrelated merchant account.
2. Reconcile any open checkouts under the old merchant before rotating credentials. Do not delete holds or assume a closed browser means a cancelled order. Previously issued orders can remain payable. Keep the old webhook functioning until these are resolved. Escalate unresolved orders, refunds, reversals and disputed deliveries to the merchant in the provider dashboard.
3. In an isolated test deployment, set the backend runtime values `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` for the same merchant and mode. Configure a signed webhook at `https://<site>/api/marketplace/payments/razorpay/webhook` for `order.paid`, `transfer.processed` and `transfer.failed`. Keep the existing link events for any historical payments. See the [Route events](https://razorpay.com/docs/webhooks/route) and [order transfer API](https://razorpay.com/docs/api/payments/route/create-transfers-orders/).
4. Enable the Route flag in the test deployment and redeploy. Create a linked account in the merchant dashboard for each grower, with that grower’s verified email. Confirm identity, bank verification and Route activation there. In **Management → Payouts**, compare the request to the independent dashboard record, then type the full linked account ID from Razorpay to approve. Decline mismatches with a reason. Do not enter private details in the reason.
5. Test single and multiple growers, an unapproved grower, cancelled checkout, duplicate callbacks, a failed transfer, and a cash settlement. Compare the payment amount and each transfer with the merchant dashboard. Under **Management → Orders**, refresh transfer status for unresolved transfers. Investigate failures or reversals before paying anyone manually.
6. Repeat with the approved production merchant and its own live webhook and account IDs. Keep test credentials and data out of production. Update the encrypted backend environment backup. Only enable the flag after the operating team can reconcile payments and handle refunds. Revert the flag and redeploy to pause new online checkouts. Retain credentials for status checks and signed events.
