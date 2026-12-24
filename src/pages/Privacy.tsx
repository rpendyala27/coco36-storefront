import type React from 'react';
import { CookieSettingsButton } from '../components/CookieBanner';
import { RichText } from '../components/RichText';
import { SupportContactLink } from '../components/SupportContact';
import { GRIEVANCE_OFFICER_ID, grievanceOfficerLines } from '../content/statutory';
import { LEGAL_NAME } from '../seo/site';

/**
 * Soft-launch privacy notice. Plain-language summary written for India DPDP
 * Act compliance, replace with counsel-reviewed version before scaling.
 */
export const Privacy = () => {
  const lastUpdated = '24 December 2026';
  return (
    <div className="pt-24 pb-20 px-6 md:px-12 lg:px-20 max-w-3xl mx-auto text-brand-ink">
      <h1 className="text-4xl font-bold mb-3">Privacy notice</h1>
      <p className="text-sm text-brand-muted mb-10">Last updated · {lastUpdated}</p>

      <Section title="Who we are">
        <p>
          COCO36 is operated by {LEGAL_NAME}. We sell
          ingredients direct to home kitchens and craft makers from{' '}
          <a href="https://coco36.com" className="text-brand-leaf hover:underline">coco36.com</a>.
        </p>
      </Section>

      <Section title="What we collect">
        <ul className="list-disc pl-6 space-y-1">
          <li>Account: name, email, phone, when you sign up or place an order.</li>
          <li>Shipping addresses you save against your account.</li>
          <li>Enquiries: the name, contact and business details you send us through a form.</li>
          <li>Order, payment status, and shipment tracking events.</li>
          <li>Cookies and local storage for cart state, session, and pincode preference.</li>
          <li>Aggregate usage data (page views, errors) via Vercel, Sentry and, if you allow analytics, Google Analytics.</li>
        </ul>
      </Section>

      <Section title="Why we use it">
        <ul className="list-disc pl-6 space-y-1">
          <li>Fulfil your order, payments via Razorpay, shipping via our courier partners.</li>
          <li>Send transactional email via Resend (order placed, packed, shipped).</li>
          <li>Customer support and dispute resolution.</li>
          <li>Improve the product, debug errors, fix broken flows.</li>
        </ul>
      </Section>

      <Section title="Sharing">
        <p>
          We share the minimum needed with our payment processor (Razorpay),
          courier partners, email sender (Resend), and image
          CDN (Cloudinary). We do not sell personal data.
        </p>
      </Section>

      <Section title="Retention">
        <p>
          Order, invoice, and tax records are retained as long as the law
          requires (Indian GST: 8 years). Marketing data is deleted on
          request. You can delete your account by emailing the address below.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can request access, correction, or deletion of your personal
          data, and you can withdraw consent for marketing at any time. Write
          to{' '}
          <SupportContactLink className="text-brand-leaf hover:underline" />{' '}
          and we will respond within 30 days.
        </p>
      </Section>

      <Section title="Cookies">
        <p>
          Essential cookies run the shop: they keep your cart, login, and
          pincode. Google Analytics runs only after you choose Allow
          analytics. Vercel Web Analytics is cookieless. You can change your
          choice any time with Cookie settings.
        </p>
        <p>
          <CookieSettingsButton className="text-brand-leaf hover:underline" />
        </p>
      </Section>

      <Section id={GRIEVANCE_OFFICER_ID} title="Grievance officer (DPDP Act, 2023)">
        <p>
          For any question, complaint, or request about your personal data,
          contact our Grievance Officer.
        </p>
        {grievanceOfficerLines().map((line) => <p key={line}><RichText text={line} /></p>)}
      </Section>

      <Section title="Children">
        <p>
          COCO36 is intended for buyers aged 18 and over. We do not knowingly
          collect personal data from children.
        </p>
      </Section>

      <p className="text-xs text-brand-muted/70 mt-10 pt-6 border-t border-brand-line">
        This notice is a plain-language summary for our soft launch and is not legal advice;
        it will be replaced with a counsel-reviewed version as we scale.
      </p>
    </div>
  );
};

const Section = ({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) => (
  <section id={id} className="mb-8 scroll-mt-28">
    <h2 className="text-xl font-bold mb-3">{title}</h2>
    <div className="text-sm leading-relaxed text-brand-ink/90 space-y-2">{children}</div>
  </section>
);
