import type { Metadata } from 'next';
import { Contact, LegalPage } from '@/components/legal';
import { CONSENT_STORAGE_KEY, GA_ID } from '@/lib/analytics';
import { pageMetadata } from '@/lib/seo';
import { COMPANY } from '@/lib/site';

const ANALYTICS = Boolean(GA_ID);

export const metadata: Metadata = pageMetadata({
  title: 'Privacy policy',
  description: ANALYTICS
    ? 'What personal data BearingInsider processes: no accounts, no ads. Google Analytics only with consent, request logs at our host, and email if you write to us.'
    : 'What personal data BearingInsider processes: no accounts, no cookies, no analytics. Request logs at our host, settings in your browser, email if you write.',
  path: '/privacy',
});

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      summary={
        <ul>
          {ANALYTICS ? (
            <>
              <li>No accounts or ads.</li>
              <li>Google Analytics visit statistics, with cookies only if you accept.</li>
            </>
          ) : (
            <li>No accounts, cookies, analytics or ads.</li>
          )}
          <li>Our host sees your IP address to serve each page.</li>
          <li>A sample of request logs is kept for up to 7 days.</li>
          <li>Settings and lists you choose are stored in your browser.</li>
          <li>If you email us, we have your email.</li>
        </ul>
      }
      sections={[
        {
          id: 'controller',
          title: 'Controller',
          body: (
            <p>
              The controller of your personal data is <strong>{COMPANY.name}</strong>, the operator
              of BearingInsider, a company incorporated in the Republic of Panama (
              {COMPANY.register}) with its registered office at {COMPANY.address}. Contact:{' '}
              <Contact />. Panama is outside the European Economic Area, and the European Commission
              has not adopted an adequacy decision for it; we apply the GDPR as this policy
              describes. We have not appointed a data protection officer; write to the address above
              about anything in this policy.
            </p>
          ),
        },
        {
          id: 'what',
          title: 'What we process',
          body: (
            <>
              <p>
                <strong>Request data.</strong> When your browser loads a page, our hosting provider
                receives your IP address, the address of the page (which can include a wallet
                address you look up), the time, your browser&rsquo;s user agent, the referring page
                and an approximate location derived from the IP address. This is needed to deliver
                the page and protect the website from abuse. About one request in ten is kept in the
                host&rsquo;s request logs, which we use to find and fix errors.
              </p>
              <p>
                <strong>Wallet addresses.</strong> The address page reads public on-chain data for
                the address in its URL. We do not keep a list of addresses people look up; an
                address can appear in the sampled request logs above.
              </p>
              <p>
                <strong>Email.</strong> If you write to us, we process your email address, your
                message and anything you include in it.
              </p>
              {ANALYTICS ? (
                <>
                  <p>
                    <strong>Visit statistics.</strong> We use Google Analytics 4, a service of
                    Google Ireland Limited, to count visits and see which pages are used. See
                    &ldquo;Cookies and browser storage&rdquo; for how it works and how to refuse it.
                  </p>
                  <p>
                    We do not run accounts, sign-ups, newsletters, advertising, tracking pixels or
                    session recording, and we do not buy data about you.
                  </p>
                </>
              ) : (
                <p>
                  We do not run accounts, sign-ups, newsletters, analytics, advertising, tracking
                  pixels or session recording, and we do not buy data about you.
                </p>
              )}
            </>
          ),
        },
        {
          id: 'browser',
          title: 'Cookies and browser storage',
          body: (
            <>
              {ANALYTICS ? (
                <>
                  <p>
                    BearingInsider uses Google Analytics 4 (Google Ireland Limited) with Google
                    consent mode. Until you press &ldquo;Accept&rdquo; in the cookie banner, the
                    Google Analytics script is not loaded and nothing is sent to Google. If you
                    accept, Google Analytics sets the cookies <code>_ga</code> and{' '}
                    <code>_ga_*</code> to recognise a returning browser and measure visits. If you
                    press &ldquo;Only essential&rdquo;, the script is never loaded and nothing is
                    set. We do not use Google advertising features, and ad storage stays off.
                  </p>
                  <p>
                    You can change your mind at any time with &ldquo;Cookie settings&rdquo; in the
                    footer. Withdrawing consent switches analytics cookies off and deletes the{' '}
                    <code>_ga</code> cookies from your browser. Your choice is saved in your
                    browser&rsquo;s local storage under the key{' '}
                    <span className="font-mono text-[14px] text-ink">{CONSENT_STORAGE_KEY}</span>.
                  </p>
                  <p>
                    Besides the cookies, BearingInsider keeps these items in your browser&rsquo;s
                    local storage until you clear them:
                  </p>
                </>
              ) : (
                <p>
                  BearingInsider sets no cookies. It keeps these items in your browser&rsquo;s local
                  storage until you clear them:
                </p>
              )}
              <ul>
                <li>
                  <span className="font-mono text-[14px] text-ink">bearing:compare</span>: the
                  vaults you add to a comparison, at most four;
                </li>
                <li>
                  <span className="font-mono text-[14px] text-ink">bearing:watchlist</span>: the
                  products you add to your watchlist, at most 30;
                </li>
                <li>
                  <span className="font-mono text-[14px] text-ink">bearing:strategies</span>: the
                  strategies you lay out in the simulator, at most 50;
                </li>
                <li>
                  <span className="font-mono text-[14px] text-ink">bearing_ink_fdv</span>: a value
                  you type into the points calculator.
                </li>
              </ul>
              <p>
                The points value never leaves your browser. Your strategies are kept only there. A
                strategy link you copy holds the plan after the &ldquo;#&rdquo; sign, which browsers
                do not send to us; anyone you give the link to can open the plan. While a plan is
                open, the page asks our server for the past rates of the vaults and markets in it.
                That request says which ones they are, not the amounts, the name of the plan or how
                its steps are joined, and we do not store it. The comparison and the watchlist are
                sent only when you open their pages or the watchlist&rsquo;s RSS feed: the products
                are then part of the page address, so they can appear in the sampled request logs.
                We do not store the list or link it to you.
              </p>
              {ANALYTICS ? null : (
                <p>
                  If we ever add cookies or tools that need your consent, we will ask for it first
                  and update this policy.
                </p>
              )}
            </>
          ),
        },
        {
          id: 'bases',
          title: 'Purposes and legal bases',
          body: (
            <ul>
              {ANALYTICS ? (
                <li>
                  Visit statistics with Google Analytics: your consent, Art. 6(1)(a) GDPR, and for
                  storing or reading cookies on your device, the national rules that implement the
                  ePrivacy Directive. You can withdraw consent at any time; this does not affect
                  what was done before.
                </li>
              ) : null}
              <li>
                Delivering the website and keeping it secure and working (request data, sampled
                logs): our legitimate interest, Art. 6(1)(f) GDPR.
              </li>
              <li>
                Answering your email and handling complaints: our legitimate interest in replying,
                Art. 6(1)(f) GDPR, and where it concerns these terms, performing them, Art. 6(1)(b).
              </li>
              <li>
                Establishing or defending legal claims: our legitimate interest, Art. 6(1)(f) GDPR.
              </li>
            </ul>
          ),
        },
        {
          id: 'retention',
          title: 'How long we keep it',
          body: (
            <ul>
              <li>Sampled request logs: up to 7 days, then deleted by the host.</li>
              <li>
                Email: as long as needed to deal with it, and up to 3 years afterwards in case of
                claims.
              </li>
              {ANALYTICS ? (
                <li>
                  Google Analytics data: 14 months, the retention period we set in Google Analytics,
                  then deleted. The <code>_ga</code> cookies expire after at most 2 years or when
                  you withdraw consent.
                </li>
              ) : null}
              <li>Local storage: in your browser until you clear it.</li>
            </ul>
          ),
        },
        {
          id: 'recipients',
          title: 'Who processes it for us',
          body: (
            <>
              <ul>
                <li>
                  <strong>Cloudflare, Inc.</strong> hosts the website and delivers its pages, and so
                  processes the request data and the sampled logs. Cloudflare can process data
                  outside the European Economic Area, including in the United States. Those
                  transfers rely on the EU–US Data Privacy Framework, under which Cloudflare is
                  certified, and on the European Commission&rsquo;s standard contractual clauses.
                </li>
                <li>
                  <strong>OVH SAS</strong> (France) hosts the database and the indexer that read the
                  blockchains. They hold product data, not data about visitors.
                </li>
                {ANALYTICS ? (
                  <li>
                    <strong>Google Ireland Limited</strong> provides Google Analytics and processes
                    visit statistics for us. Google can transfer data to Google LLC in the United
                    States; that transfer relies on the EU–US Data Privacy Framework, under which
                    Google LLC is certified, and on standard contractual clauses.
                  </li>
                ) : null}
                <li>Our email provider, for messages you send us.</li>
              </ul>
              <p>We do not sell personal data or share it with advertisers.</p>
            </>
          ),
        },
        {
          id: 'rights',
          title: 'Your rights',
          body: (
            <>
              <p>
                You have the right to access your data and get a copy, to have it corrected or
                erased, to restrict its processing, to data portability where it applies, and to
                object to processing based on our legitimate interest. Where processing rests on
                consent, you can withdraw it at any time. Write to <Contact />. We reply within one
                month; we may ask for information that lets us confirm the request is yours.
              </p>
              <p>
                You can also complain to the data protection authority of the country where you
                live, or to Panama&rsquo;s National Authority for Transparency and Access to
                Information ( Autoridad Nacional de Transparencia y Acceso a la Información, ANTAI).
              </p>
              <p>
                We make no decisions about you based solely on automated processing, and we do not
                profile visitors.
              </p>
            </>
          ),
        },
        {
          id: 'children',
          title: 'Children',
          body: (
            <p>
              BearingInsider is not meant for people under 18, and we do not knowingly process their
              data.
            </p>
          ),
        },
        {
          id: 'changes',
          title: 'Changes to this policy',
          body: (
            <p>
              We update this policy when what we process changes. The date at the top shows the
              current version.
            </p>
          ),
        },
      ]}
    />
  );
}
