# LBS ERP - WhatsApp Fee Receipt Setup

## Current implementation behavior

- Fee payment is saved using the existing fee service.
- If the student has an explicitly recorded parent WhatsApp number and consent, a durable outbox job is created.
- The background worker sends the existing ERP PDF receipt with a Meta WhatsApp Utility template.
- WhatsApp failures are isolated from the fee payment response and retried up to five attempts.
- Existing students default to whatsappConsent=false; no historic parent number is automatically opted in.
- WhatsApp remains disabled until all Meta credentials and the approved template are configured.

## Meta setup required from the school

1. Create or use a Meta Business Portfolio and a Meta Developer App with the WhatsApp product.
2. Add/verify the school's WhatsApp Business Account and the phone number used for school messaging.
3. Obtain the Phone Number ID and a long-lived/permanent system-user access token with the required WhatsApp Business messaging permissions.
4. In WhatsApp Manager, create and obtain approval for a Utility template named exactly as configured in WHATSAPP_FEE_TEMPLATE_NAME.
5. Configure the template with:
   - Header: Document (PDF)
   - Body placeholders in this exact order: student name, amount (INR), receipt number, class/section, fee month(s), payment date, payment mode.
6. Configure the Meta webhook callback URL as https://YOUR_API_HOST/api/webhooks/whatsapp and subscribe to the messages webhook field.
   - Set the verify token to the same random value as WHATSAPP_WEBHOOK_VERIFY_TOKEN.
   - Set WHATSAPP_APP_SECRET to the Meta App Secret so webhook signatures can be verified.
7. Add the environment variables below to the backend host (Render/local backend). Never put secrets in React/Vite environment variables or send them in chat.
8. Only after the approved template, webhook, credentials and parent consent are ready, set WHATSAPP_ENABLED=true.

## Backend environment variables

- WHATSAPP_ENABLED=false
- WHATSAPP_ACCESS_TOKEN=
- WHATSAPP_PHONE_NUMBER_ID=
- WHATSAPP_BUSINESS_ACCOUNT_ID=
- WHATSAPP_GRAPH_API_VERSION= (required; use a currently supported Meta Graph API version)
- WHATSAPP_APP_SECRET=
- WHATSAPP_WEBHOOK_VERIFY_TOKEN=
- WHATSAPP_FEE_TEMPLATE_NAME=fee_payment_receipt
- WHATSAPP_TEMPLATE_LANGUAGE=en

## Parent consent workflow

An administrator opens the Student Profile and enters the parent's WhatsApp number. Tick the consent checkbox only after the parent has explicitly agreed to receive fee/payment updates. Unchecking consent revokes future automatic notifications.

## Safe testing

1. Keep WHATSAPP_ENABLED=false while testing existing fee collection and PDF receipt generation.
2. Configure Meta test credentials and an approved test template in a non-production environment.
3. Use a test student with a parent-controlled test number and recorded consent.
4. Make one test payment and verify the outbox record, sent message, attached PDF and webhook delivery status.
5. Test invalid number, revoked consent, missing template, temporary API outage, worker restart and duplicate enqueue.
6. Enable production only after the test checklist passes.

Meta may charge for delivered template messages based on category and recipient country. Confirm current rates in WhatsApp Manager before enabling broad use.