# Polar Pals A/C Rentals

A static GitHub Pages website with a Supabase backend, Stripe recurring subscriptions, private ID uploads, and Calendly installation scheduling.

## What Is Included

- Static customer website: `index.html`, `styles.css`, `app.js`
- Public browser configuration: `config.js`
- Supabase schema and RLS policies: `supabase/migrations/202608050001_initial_schema.sql`
- Private ID document bucket: `identity-documents`
- Supabase Edge Functions:
  - `create-checkout-session`
  - `create-portal-session`
  - `update-unit-quantity`
  - `admin-update-customer`
  - `stripe-webhook`
  - `geocode-customers`
- Starter privacy notice: `privacy.html`

## Local Preview

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`.

## Supabase Setup, Step By Step

Supabase does three jobs for this website:

- Customer accounts
- The database tables that store customer profiles and subscription status
- Private storage for uploaded driver's licenses or IDs

### 1. Create Your Supabase Project

1. Go to `https://supabase.com/dashboard`.
2. Click `New project`.
3. Choose an organization, enter a project name, set a database password, and create the project.
4. Wait for Supabase to finish provisioning the project.

Your project ref is the short ID in your Supabase URL:

```text
https://YOUR_PROJECT_REF.supabase.co
```

For example, if your project URL is:

```text
https://abcdefghijklm.supabase.co
```

then your project ref is:

```text
abcdefghijklm
```

### 2. Run The Database Setup SQL

This is the easiest setup path.

1. In the Supabase dashboard, open your project.
2. Go to `SQL Editor`.
3. Click `New query`.
4. Open this local file: `supabase/migrations/202608050001_initial_schema.sql`.
5. Copy the entire file.
6. Paste it into the Supabase SQL editor.
7. Click `Run`.

That creates:

- `customer_profiles`
- `installation_appointments`
- A private Storage bucket named `identity-documents`
- Row Level Security policies so customers can only access their own records

### 3. Get The Public Website Values

In Supabase, find your project URL and public key:

1. Go to `Project Settings` or `Connect`.
2. Find the project URL. It looks like `https://YOUR_PROJECT_REF.supabase.co`.
3. Go to `Settings` -> `API Keys`.
4. Copy your `publishable` key. If your project only shows older keys, copy the `anon public` key.

Edit `config.js` and paste those values here:

```js
window.POLAR_PALS_CONFIG = {
  supabaseUrl: "https://YOUR_PROJECT_REF.supabase.co",
  supabaseAnonKey: "YOUR_PUBLISHABLE_OR_ANON_PUBLIC_KEY",
  authRedirectUrl: "https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals",
  calendlyUrl: "https://calendly.com/YOUR_CALENDLY_USER/ac-installation",
  unitPriceLabel: "$129/mo per unit",
  unitPriceCents: 12900,
  contactLine: "Call or text 757-555-COOL",
  maxUnits: 8
};
```

The `supabaseAnonKey` name is kept for compatibility with Supabase's older wording. A newer `sb_publishable_...` key is okay there.

Never paste a Supabase secret key, service role key, or Stripe secret key into `config.js`.

`authRedirectUrl` controls where email confirmation links send customers after they click the confirmation email. Use your live GitHub Pages URL for production.

### 4. Configure Login Redirects

In Supabase:

1. Go to `Authentication` -> `URL Configuration`.
2. Set `Site URL` to your final GitHub Pages URL.
3. Add these redirect URLs:

```text
http://localhost:8000
http://localhost:8000/**
https://polarpalsacrentals.github.io
https://polarpalsacrentals.github.io/**
https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals
https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals/**
```

Use the `polarpalsacrentals.github.io` URL if that is your actual GitHub Pages repository. Use the longer URL only if your site is published from a normal project repository.

If confirmation emails send users to `http://localhost:3000`, Supabase is still using its default Site URL. Change the `Site URL` value above, save it, then create a fresh test account.

While testing locally, use:

```text
http://localhost:8000
```

For production, use your real GitHub Pages URL. If your repository is named `polarpalsacrentals.github.io`, the URL is probably:

```text
https://polarpalsacrentals.github.io
```

If your repository is a normal project repository, the URL usually includes the repository name:

```text
https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals
```

### 5. Link This Folder To Supabase

This part uses the Supabase CLI from your terminal:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
```

If you prefer the CLI instead of the SQL editor, you can also run:

```bash
supabase db push
```

But if you already pasted and ran the SQL in the dashboard, you do not need `supabase db push`.

## Stripe Setup, Step By Step

Stripe does the payment work. Supabase stores your Stripe secret values and runs the backend functions that talk to Stripe.

Use Stripe `test mode` first. Later, when everything works, repeat these steps with live Stripe keys and live Stripe prices.

### 1. Create The Stripe Product And Monthly Price

This happens in Stripe.

1. Open Stripe Dashboard.
2. Go to `Product catalog`.
3. Create a product named `Polar Pals A/C Rental`.
4. Add a recurring monthly price for one A/C unit.
5. Copy the price ID that starts with `price_`.

The product ID and price ID are different:

- Product ID starts with `prod_`. It represents what you sell, such as `Polar Pals A/C Rental`.
- Price ID starts with `price_`. It represents how that product is billed, such as `$129 per month`.

Use the `price_...` value for `STRIPE_PRICE_ID`, not the `prod_...` value.

If you only see a `prod_...` ID, you have the product but still need to create or open its recurring monthly price.

### 2. Configure The Stripe Customer Portal

This happens in Stripe, not on this website.

The Customer Portal is a Stripe-hosted page where customers can manage payment methods and invoices after they subscribe. The website has a `Billing and invoices` button. That button asks Supabase to create a Stripe portal session, then sends the customer to Stripe.

In Stripe:

1. Go to `Settings` -> `Billing` -> `Customer portal`, or open `https://dashboard.stripe.com/settings/billing/portal`.
2. Save a portal configuration for test mode.
3. Turn off customer cancellation if you want all cancellations to require your approval.
4. Turn on payment method updates.
5. Turn on invoice history if you want customers to see invoices.
6. Optional: keep `Update quantities` off if you want A/C quantity changes to happen only through this website.
7. Save the portal settings.

This project lets customers update A/C quantity from the website dashboard. That dashboard button calls the `update-unit-quantity` Supabase function. Customers can also submit cancellation requests from the website, but those requests do not cancel the Stripe subscription automatically.

When a cancellation request is approved, you still cancel the subscription manually in Stripe.

### 3. Add Stripe Values To Supabase Function Secrets

This happens in Supabase.

Function secrets are private backend settings. They are different from `config.js`.

From this project folder, first link Supabase:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
```

Then save the backend Stripe settings:

```bash
supabase secrets set \
  STRIPE_SECRET_KEY=sk_test_or_live_key \
  STRIPE_PRICE_ID=price_your_monthly_price \
  SITE_URL=https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals
```

You will add `STRIPE_WEBHOOK_SECRET` after creating the webhook in step 5.

To confirm what secrets are saved:

```bash
supabase secrets list
```

### 4. Deploy The Supabase Edge Functions

This happens from your terminal.

```bash
supabase functions deploy create-checkout-session
supabase functions deploy create-portal-session
supabase functions deploy update-unit-quantity
supabase functions deploy admin-update-customer
supabase functions deploy stripe-webhook
supabase functions deploy geocode-customers
```

### 5. Add The Stripe Webhook Endpoint

This happens in Stripe.

The webhook is how Stripe tells Supabase that a subscription was created, updated, canceled, or deleted. Without this, customers might pay successfully but your website dashboard would not know the subscription status.

In Stripe:

1. Go to `Workbench` -> `Webhooks`, or open `https://dashboard.stripe.com/webhooks`.
2. Click `Create an event destination`.
3. Choose events from `Your account`.
4. Choose `Webhook endpoint`.
5. Paste this endpoint URL:

```text
https://YOUR_PROJECT_REF.supabase.co/functions/v1/stripe-webhook
```

6. Select these events:

```text
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
```

7. Save/create the endpoint.
8. Open the new webhook endpoint and copy its signing secret. It starts with `whsec_`.
9. Save that value in Supabase:

```bash
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_your_webhook_signing_secret
```

### 6. Switch From Stripe Test Mode To Live Mode

This happens when you are ready to accept real payments.

In Stripe:

1. Activate your Stripe account if Stripe asks for business details.
2. Toggle from test/sandbox mode to live mode.
3. Create or confirm your live product and live monthly recurring price.
4. Copy the live price ID that starts with `price_`.
5. Go to `Developers` -> `API keys` and copy your live secret key. It starts with `sk_live_`.
6. Create a live-mode webhook endpoint for:

```text
https://YOUR_PROJECT_REF.supabase.co/functions/v1/stripe-webhook
```

7. Subscribe the live webhook to the same four events:

```text
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
```

8. Copy the live webhook signing secret. It starts with `whsec_`.
9. Configure the live-mode Customer Portal settings.

Then update Supabase secrets:

```bash
supabase secrets set \
  STRIPE_SECRET_KEY=sk_live_your_live_secret_key \
  STRIPE_PRICE_ID=price_your_live_monthly_price \
  STRIPE_WEBHOOK_SECRET=whsec_your_live_webhook_secret \
  SITE_URL=https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals
```

Supabase makes updated secrets available to Edge Functions immediately. Redeploy only if you changed function code:

```bash
supabase functions deploy create-checkout-session
supabase functions deploy create-portal-session
supabase functions deploy update-unit-quantity
supabase functions deploy admin-update-customer
supabase functions deploy stripe-webhook
supabase functions deploy geocode-customers
```

Test and live Stripe objects are separate. A test price, test customer, test subscription, or test webhook secret cannot be reused for live payments.

## Supabase Edge Function Secret Reference

These are backend-only values used by the Supabase Edge Functions. Do not put them in `config.js`.

| Secret name | Where it comes from |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe Developers/API keys, starts with `sk_test_` or `sk_live_` |
| `STRIPE_PRICE_ID` | Stripe recurring monthly price, starts with `price_` |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook endpoint signing secret, starts with `whsec_` |
| `SITE_URL` | Your final GitHub Pages URL |
| `GEOCODER_EMAIL` | Optional contact email sent to Nominatim |
| `GEOCODER_USER_AGENT` | Optional geocoder user agent identifying your app |

Optional:

```bash
supabase secrets set STRIPE_PRORATION_BEHAVIOR=create_prorations
```

Optional geocoder identification:

```bash
supabase secrets set \
  GEOCODER_EMAIL=you@example.com \
  GEOCODER_USER_AGENT="PolarPalsACRentals/1.0 (you@example.com)"
```

Supabase automatically provides its own Edge Function variables, including `SUPABASE_URL`, `SUPABASE_SECRET_KEYS`, and the legacy `SUPABASE_SERVICE_ROLE_KEY`. Do not try to set custom secrets that start with `SUPABASE_`; the Supabase CLI skips those names.

## Admin Dashboard

Open the admin dashboard at:

```text
https://polarpalsacrentals.github.io/admin.html
```

The dashboard lets an admin:

- View all customers
- Search and filter customer accounts
- Update customer service status and admin notes
- Open a temporary signed link to a customer's uploaded ID
- Review and update cancellation requests
- Edit customer profile details and A/C unit counts
- View geocoded customer addresses on a map

When an admin changes a subscribed customer's A/C unit count, the `admin-update-customer`
Edge Function updates Stripe subscription quantity and then saves the new count in Supabase.
For customers without an active Stripe subscription, it updates only the saved profile.

### Add Yourself As Admin

First, create your normal website account through the site. Then add that account to `admin_users`.

In Supabase:

1. Go to `SQL Editor`.
2. Run this SQL with your admin email:

```sql
insert into public.admin_users (id, email)
select id, email
from auth.users
where email = 'YOUR_ADMIN_EMAIL@example.com'
on conflict (id) do update
set email = excluded.email;
```

After that, sign in at `admin.html` with the same email and password.

### Admin Map

The admin map uses Leaflet with OpenStreetMap tiles. Customer markers appear after coordinates are saved to each customer profile.

Click `Map addresses` in the admin dashboard to geocode up to 10 missing customer addresses at a time. This uses the `geocode-customers` Supabase Edge Function and stores `latitude` and `longitude` on the customer profile.

If a saved pin looks wrong, select that customer and click `Remap pin`. The geocoder validates that returned coordinates are in the mainland U.S. and match the customer's state plus city or ZIP. If the exact street address is not available in OpenStreetMap, the dashboard may save an approximate city or ZIP match and label it as approximate.

The geocoder uses OpenStreetMap Nominatim. Keep geocoding light: the public Nominatim service allows low-volume use and requires no more than one request per second. For larger customer lists, use a dedicated paid geocoding provider.

## Website Configuration Reference

Only public values belong in `config.js`:

```js
window.POLAR_PALS_CONFIG = {
  supabaseUrl: "https://YOUR_PROJECT_REF.supabase.co",
  supabaseAnonKey: "YOUR_PUBLISHABLE_OR_ANON_PUBLIC_KEY",
  authRedirectUrl: "https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals",
  calendlyUrl: "https://calendly.com/YOUR_CALENDLY_USER/ac-installation",
  unitPriceLabel: "$129/mo per unit",
  unitPriceCents: 12900,
  contactLine: "Call or text 757-555-COOL",
  maxUnits: 8
};
```

Use `config.example.js` if you ever want to reset the file back to placeholders.

## GitHub Pages Deployment

1. Push this folder to a GitHub repository.
2. In GitHub, open Settings -> Pages.
3. Set source to the repository branch and root folder.
4. Use the generated GitHub Pages URL as `SITE_URL` in Supabase secrets.

## Customer Flow

1. Customer creates an account or signs in.
2. Customer saves profile details and uploads ID.
3. Customer starts a recurring Stripe subscription.
4. Stripe webhook updates subscription status in Supabase.
5. Customer manages payment methods and invoices through the Stripe portal.
6. Customer changes A/C quantity from the dashboard.
7. Customer submits cancellation requests from the dashboard.
8. Admin reviews cancellation requests and manually cancels service in Stripe when appropriate.
9. Customer schedules installation through Calendly.

## Troubleshooting

If clicking `Start subscription` shows `Failed to send a request to the edge function`, check that the Supabase Edge Functions are deployed:

```bash
supabase functions list --project-ref YOUR_PROJECT_REF
```

You should see:

```text
create-checkout-session
create-portal-session
update-unit-quantity
admin-update-customer
stripe-webhook
geocode-customers
```

If any are missing, deploy them:

```bash
supabase functions deploy create-checkout-session --project-ref YOUR_PROJECT_REF
supabase functions deploy create-portal-session --project-ref YOUR_PROJECT_REF
supabase functions deploy update-unit-quantity --project-ref YOUR_PROJECT_REF
supabase functions deploy admin-update-customer --project-ref YOUR_PROJECT_REF
supabase functions deploy stripe-webhook --project-ref YOUR_PROJECT_REF
supabase functions deploy geocode-customers --project-ref YOUR_PROJECT_REF
```

Before accepting live customers, replace the starter privacy notice with your final policy and confirm your identity-document retention process.

## Admin service cancellation and previous customers

The customer dashboard's cancellation form accepts an optional reason. In the admin panel, select the customer, review their request reason and preferred end date, optionally add an admin reason, then choose **Cancel service and stop monthly billing** and confirm. This action ends service immediately, regardless of the preferred date. It cancels the verified Stripe rental subscription without creating a final prorated invoice or issuing a refund. Existing balances are not forgiven. Stripe's cancellation behavior is documented at https://docs.stripe.com/api/subscriptions/cancel?api-version=2024-06-20.

The customer profile is retained with service stage `ended`, displayed as **Previous customer** in the list and filter. The immutable `service_cancellations` history stores the cancellation date, administrator, subscription, admin reason (or customer reason when no admin reason was provided), and the original customer reason separately. Open requests are marked completed in the same database transaction. Changing a request status or service stage manually still does not cancel Stripe billing.

Deploy in this order:

```bash
supabase db push
supabase functions deploy admin-cancel-service --project-ref YOUR_PROJECT_REF
```

Then publish the updated `admin.html`, `admin.js`, and `index.html`. The migration `202611270001_service_cancellations.sql` must be applied before the updated admin page is published. No live subscriptions need to be cancelled during deployment.

If Stripe cancellation succeeds but database finalization fails, the admin action reports that billing stopped and asks you to retry. Repeating the action recognizes the already cancelled subscription and finishes saving history without cancelling again or replacing the original history. A changed or ambiguous Stripe mapping requires syncing/review before cancellation.

Validation:

```bash
npx --yes deno test --allow-env supabase/functions/_shared/*_test.ts
npx --yes deno check supabase/functions/admin-cancel-service/index.ts
```

In a test environment, submit a customer cancellation request with a note, cancel from an admin account, verify Stripe reports `canceled`, verify the Previous customer filter and both reasons in history, and verify the request is completed. Also check a cancellation without a customer request and that a non-admin cannot invoke the action or write cancellation history.
