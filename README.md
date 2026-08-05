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
  - `stripe-webhook`
- Starter privacy notice: `privacy.html`

## Local Preview

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`.

## Supabase Setup

1. Create a Supabase project.
2. Run the SQL in `supabase/migrations/202608050001_initial_schema.sql`, or use the Supabase CLI:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

3. In Supabase Auth settings, add your GitHub Pages URL to allowed redirect URLs.
4. Keep the `identity-documents` bucket private.

## Stripe Setup

1. Create a Stripe product named `Polar Pals A/C Rental`.
2. Add a recurring monthly price for one A/C unit.
3. Copy that recurring price ID into the `STRIPE_PRICE_ID` Supabase function secret.
4. Configure the Stripe Customer Portal to allow cancellations and subscription quantity changes.
5. Add a Stripe webhook endpoint:

```text
https://YOUR_PROJECT_REF.functions.supabase.co/stripe-webhook
```

Subscribe it to these events:

```text
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
```

## Edge Function Secrets

Set these in Supabase:

```bash
supabase secrets set \
  SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY \
  STRIPE_SECRET_KEY=sk_live_or_test_key \
  STRIPE_PRICE_ID=price_your_monthly_price \
  STRIPE_WEBHOOK_SECRET=whsec_your_webhook_secret \
  SITE_URL=https://YOUR_GITHUB_USERNAME.github.io/Polar_Pals_AC_Rentals
```

Optional:

```bash
supabase secrets set STRIPE_PRORATION_BEHAVIOR=create_prorations
```

Deploy the functions:

```bash
supabase functions deploy create-checkout-session
supabase functions deploy create-portal-session
supabase functions deploy update-unit-quantity
supabase functions deploy stripe-webhook
```

## Website Configuration

Edit `config.js`:

```js
window.POLAR_PALS_CONFIG = {
  supabaseUrl: "https://YOUR_PROJECT_REF.supabase.co",
  supabaseAnonKey: "YOUR_SUPABASE_ANON_KEY",
  calendlyUrl: "https://calendly.com/YOUR_CALENDLY_USER/ac-installation",
  unitPriceLabel: "$129/mo per unit",
  unitPriceCents: 12900,
  contactLine: "Call or text 757-555-COOL",
  maxUnits: 8
};
```

Only public values belong in `config.js`. Never put Stripe secret keys or the Supabase service role key in the website files.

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
5. Customer manages cancellation and billing through the Stripe portal.
6. Customer changes A/C quantity from the dashboard.
7. Customer schedules installation through Calendly.

Before accepting live customers, replace the starter privacy notice with your final policy and confirm your identity-document retention process.
