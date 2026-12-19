# Verify phone numbers with WhatsApp

HyGrow prepares a one-time message. The account holder opens WhatsApp, reviews the message and taps **Send** from the number saved in HyGrow. The app checks for a signed incoming message from that number and shows **Verified**. This proves access to the WhatsApp number at that time. It does not enable sign-in, password recovery, alerts or notification delivery.

## Keep verification free

Use Meta's Cloud API directly. HyGrow makes no outbound WhatsApp API requests. It needs no messaging access token, paid template, SMS provider, subscription or payment method. Incoming messages from users have no Meta messaging fee. See [Meta's pricing and examples](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).

Start with Meta's test number and your own WhatsApp account. Skip prompts to add billing, send a sample template or start an ad. If a provider requires payment, stop. Public use requires an eligible business number you control. Use an existing spare line if available. Carrier data, a new line and hosting are separate costs.

## 1. Create the Meta app

1. Sign into [Meta for Developers](https://developers.facebook.com/apps/) and finish developer registration if prompted.
2. Click **Create App**. Enter the app name and contact email. Select **Connect with customers through WhatsApp**.
3. Choose or create the business portfolio that will own HyGrow. Review the requirements and click **Create app**.
4. Open **Use cases → Customize → Quickstart → Start using the API**. In **API Setup**, connect or create a WhatsApp Business account (Messaging account).
5. Under **From**, select Meta's test number. Record its international number and its numeric **Phone number ID**. Also keep the separate **Messaging account ID** (WABA ID) handy for checking subscriptions. Under **To**, add and verify your personal WhatsApp number as a permitted tester if prompted. Use that same personal number in your HyGrow profile. Skip **Send message**.
6. Open **App settings → Basic** and reveal the **App secret**. Keep it private. Generate a separate random 32-character or longer alphanumeric verify token with a password manager. Save it for steps 2 and 3.

See [Meta's setup guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started). Some dashboards show **WhatsApp → API Setup** directly.

## 2. Configure the HyGrow backend

1. Confirm that both HyGrow Backend and Frontend are running a revision that includes this feature. A source-only push runs checks. The [release workflow](COOLIFY.md#deploy-from-github) deploys on a version increase.
2. Open **Coolify → HyGrow → production → HyGrow Backend → Environment Variables**. Set these four runtime variables on the backend only.

| Variable | What to enter |
| --- | --- |
| `HYGROW_WHATSAPP_BUSINESS_PHONE` | The **From** number with a leading `+`, country code and digits |
| `HYGROW_WHATSAPP_PHONE_NUMBER_ID` | The **Phone number ID** paired with that number |
| `HYGROW_WHATSAPP_APP_SECRET` | The app secret from **App settings → Basic** |
| `HYGROW_WHATSAPP_VERIFY_TOKEN` | Your separate random verification token |

3. Save and redeploy the backend. Confirm that [readiness](https://hygrow-india.duckdns.org/readyz) returns `ready: true`. The backend creates its verification table on startup.
4. Open [the callback URL](https://hygrow-india.duckdns.org/api/whatsapp/webhook) without parameters. **403** is expected before Meta sends a valid challenge. **404** usually means a missing or invalid setting or an older backend. An HTML app page means the proxy is pointing at the frontend.

Never paste secrets into chat, frontend settings, screenshots, logs or Git. Meta sends the verify token in the callback query string during setup. The bundled Nginx configuration suppresses access logs for that endpoint. Exclude its query strings from any other proxy logs as well.

## 3. Connect the webhook

1. In [Meta App Dashboard](https://developers.facebook.com/apps/), select the HyGrow app. Go to **Use cases → Customize → Configuration** or **WhatsApp → Configuration**. Open **Webhooks → Edit**.
2. Paste this exact callback URL.

   ```text
   https://hygrow-india.duckdns.org/api/whatsapp/webhook
   ```

3. Paste the value of `HYGROW_WHATSAPP_VERIFY_TOKEN` into **Verify token**. Click **Verify and save**.
4. Under webhook fields for **WhatsApp Business Account**, subscribe to **messages**. The app needs the `whatsapp_business_messaging` permission to receive these events. See [Meta's webhook setup](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint) and [permissions](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview).
5. If real incoming messages do not arrive, check the app subscription described below. A successful callback challenge alone only confirms Meta can reach the server.

## 4. Verify a number

1. Sign in to HyGrow. Open **Settings → Account**. Add your own phone with the correct country code. If a number is already saved, use **Edit profile** to change it.
2. Select **Verify** next to **Phone number**. Click **Generate code**. Check the recipient matches the HyGrow business number.
3. Choose **Open WhatsApp** and tap **Send** without editing the message. Only send a code you generated for your own account. On a computer without WhatsApp Web, copy the entire message shown in the dialog into a chat with the displayed business number from your phone.
4. Return to HyGrow. Leave the dialog open for the automatic check or select **Check verification**. Look for **Phone number verified** and the **Verified** label in Account. No WhatsApp reply is sent.
5. For a negative test with a test account, change the saved number and confirm the label clears. An old message cannot verify the new number.

## 5. Move from the test number to real users

1. Complete the publishing requirements shown for the app and business portfolio. Test numbers are for development. Avoid migrating or deleting an active personal WhatsApp account.
2. In [WhatsApp Manager](https://business.facebook.com/wa/manage/phone-numbers/), choose the correct business, add a dedicated eligible number and complete the ownership check. Follow [Meta's phone number guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers).
3. For a manually added number, complete [Cloud API registration](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/registration). In [Graph API Explorer](https://developers.facebook.com/tools/explorer/) select your app and an authorized account with access to the number. Grant `whatsapp_business_messaging`. Submit a **POST** to `/<PHONE_NUMBER_ID>/register` using the actual numeric ID and this JSON body. Replace the placeholder with a private six-digit two-step verification PIN and keep it securely. This is a setup operation. Keep the token and PIN out of HyGrow.

   ```json
   { "messaging_product": "whatsapp", "pin": "<SIX_DIGIT_PIN>" }
   ```

4. Check the subscription for the production Messaging account. In Coolify replace the test **business phone** and **phone number ID** together, redeploy the backend and repeat step 4 from a different phone. Reconfigure the app secret and webhook if you changed Meta apps.
5. Complete Meta's publishing checks and switch the app to live use before onboarding other users. If Meta requires a paid service for your particular setup, keep the feature disabled until you have an eligible free setup.

### Check the Messaging account subscription

In [Graph API Explorer](https://developers.facebook.com/tools/explorer/), select the same app, choose an account authorized for your business and grant `whatsapp_business_management`. With the current API version, submit **GET** `/<WABA_ID>/subscribed_apps` using the Messaging account ID. If the app is missing, submit **POST** to that same path with an empty body. Confirm success and repeat **GET** to check the app ID. See [Meta's subscription guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/manage-webhooks). HyGrow never needs the Explorer access token.

### Require a verified number

Leave `HYGROW_REQUIRE_VERIFIED_PHONE=false` while setting up the app. A valid configuration alone cannot prove that Meta is delivering messages. First verify a real number through the production site, confirm that a wrong sender fails, and check the flow for a new account with no phone saved. Make sure every administrator can verify their own number.

Once the production receiving number works for ordinary users, set `HYGROW_REQUIRE_VERIFIED_PHONE=true` on the Coolify backend and redeploy. When configured, HyGrow then requires a verified email and the current phone number before opening the workspace. The contact and recovery routes stay available. If inbound delivery fails, reset the flag to `false` and redeploy. Email verification remains mandatory.

### Troubleshooting

- **Still waiting** — Check the sending number, destination, unchanged message, app subscription and Phone number ID. Meta's sample webhook cannot verify a real account. If a username hides the sender's phone number, HyGrow cannot verify it from the user ID alone. See [Meta's webhook payloads](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview).
- **Expired or replaced** — Codes expire after 10 minutes. A replacement is available after one minute. Only the newest code for the account works. Signing out of the requesting session cancels pending verification. A completed verification survives sign-out.
- **Unavailable** — Check the four backend variables and deployed revision. Removing the variables and redeploying disables new verification. Existing records remain intact.
- **Webhook rejected** — Check the app secret, the verify token, and any proxy that modifies POST bodies. HyGrow checks Meta's signature over the original bytes and ignores messages for other business numbers. It stores a hash of each pending message and clears that hash on success.
