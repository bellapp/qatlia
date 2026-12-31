import type { LegalCatalog } from './fr';

export const legalEn: LegalCatalog = {
  updated: 'Last updated: {date}',
  backHome: 'Back to home',
  otherDocs: 'Legal documents',
  contactLine: 'Questions about these documents? Email us at {email} or message us on WhatsApp at {whatsapp}.',
  checkoutNotice: 'By paying you accept our terms:',
  nav: {
    terms: 'Terms of Service',
    privacy: 'Privacy',
    refund: 'Refunds',
  },
  terms: {
    title: 'Terms of Service and Sale',
    summary: 'The rules for using QatliA and the conditions for buying credits.',
    sections: {
      s1: {
        title: 'Who we are',
        body:
          'QatliA is an online service, available at qatlia.ma, that helps woodworkers prepare their cutting plans. It is operated by an individual based in Morocco.\n\n' +
          'To reach us: {email} or WhatsApp at {whatsapp}.\n\n' +
          'By creating an account or buying credits, you accept these terms. If you do not accept them, do not use the service.',
      },
      s2: {
        title: 'The service',
        body:
          'With QatliA you can:\n' +
          '- photograph a cut list and extract its pieces with artificial intelligence;\n' +
          '- compute an optimized cutting plan for your panels;\n' +
          '- export the plan (PDF, DXF, image) and prepare a quote for your customer.\n\n' +
          'The service evolves regularly: a feature may be added, changed or withdrawn.',
      },
      s3: {
        title: 'Your account',
        body:
          'You create an account with an email address and a password, or with your Google account. The information you provide must be accurate.\n\n' +
          'You are responsible for keeping your password confidential and for what is done from your account. Tell us straight away if you think someone else has used it.',
      },
      s4: {
        title: 'Credits',
        body:
          'Credits pay for analyses:\n' +
          '- a complete analysis costs {visionCost} credit. It covers the scan of the cut list, up to {maxScans} photos when it spans several pages, and every re-run of that list for {windowHours} hours;\n' +
          '- for lists typed by hand, {visionCost} credit covers {typedLists} lists, with the re-runs of each for {windowHours} hours;\n' +
          '- exports and quotes are free.\n\n' +
          'Every new account receives {freeCredits} free credits. A failed analysis is not charged.\n\n' +
          'Credits stay on your balance for as long as your account is open. They have no cash value: they cannot be exchanged for money (except for a refund under our refund policy) or transferred to another account.',
      },
      s5: {
        title: 'Prices and payment',
        body:
          'Pack prices are shown on the Credits page before any payment.\n\n' +
          'Card payments are processed by Creem, our authorized reseller (Merchant of Record). Creem is the seller of the transaction, collects any applicable taxes, appears on your bank statement and sends you the receipt. Its own terms apply to the payment. Card prices are in US dollars (USD).\n\n' +
          'Manual payments in dirhams (agency, money transfer, bank transfer): you receive an order number, and the credits are added once your payment has been checked.\n\n' +
          'We never see or store your card details.',
      },
      s6: {
        title: 'One-off purchases, no subscription',
        body:
          'Every pack is paid for once. QatliA sells no subscription: nothing renews or is charged automatically after your purchase.',
      },
      s7: {
        title: 'Refunds',
        body:
          'Purchased credits you have not used can be refunded for {days} days after the payment, under the conditions of our refund policy.',
      },
      referral: {
        title: 'Inviting friends',
        body:
          'Every account has a referral code and link. A woodworker who creates an account with your code or link becomes your referred friend:\n' +
          '- each time they buy, you receive {referralPercent}% of the credits of the pack bought;\n' +
          '- they receive {referralPercent}% extra credits on their first purchase.\n\n' +
          'The code is given before the first purchase; after that, the referrer never changes. Nobody can refer themselves. Referral credits are free credits: they cannot be refunded or exchanged for money.\n\n' +
          'If a purchase is refunded, the referral credits it gave are taken back, up to the remaining balance. In case of abuse (for instance accounts created to refer oneself), we may remove a referral and the credits it brought.\n\n' +
          'We may change the rate or end the referral programme: the change applies to later purchases, never to credits already received.',
      },
      s8: {
        title: 'Your content',
        body:
          'Your projects, photos and quotes belong to you. You only authorize us to process them in order to provide the service.\n\n' +
          'If you enter your own customers’ details (in a quote, for example), you must be entitled to do so, and you remain responsible to them for that data.',
      },
      s9: {
        title: 'Check before you cut',
        body:
          'An AI reading of a photo can contain mistakes (a misread figure, a missed piece), and a cutting plan depends on the dimensions you enter. Always review the piece list and the plan before cutting a panel.\n\n' +
          'QatliA is provided as is. We cannot be held liable for lost material or a wrong cut that results from a plan that was not checked. In any case, our liability is limited to the amount you paid us over the last twelve months.\n\n' +
          'We do what is needed to keep the service available, but cannot guarantee uninterrupted or error-free operation.',
      },
      s10: {
        title: 'Prohibited use',
        body:
          'You must not:\n' +
          '- bypass the credit count or the limits of the service;\n' +
          '- scrape data at scale, disrupt the service or try to access an account that is not yours;\n' +
          '- use the service for any illegal activity.\n\n' +
          'If you do, we may suspend or close the account concerned.',
      },
      s11: {
        title: 'Closing your account',
        body:
          'You can ask us to close your account at any time by writing to us. Any remaining credits are then lost, unless they are still refundable under our refund policy.',
      },
      s12: {
        title: 'Changes',
        body:
          'We may change these terms. The update date is shown at the top of the page; for a significant change, we let you know in the app or by email. Continuing to use QatliA after the change means you accept it.',
      },
      s13: {
        title: 'Governing law and disputes',
        body:
          'These terms are governed by Moroccan law. If you disagree with us, write to us first: we always look for an amicable solution. Failing that, the dispute will go before the competent Moroccan courts, without prejudice to the rights the law of your country of residence gives you as a consumer.',
      },
    },
  },
  privacy: {
    title: 'Privacy Policy',
    summary: 'What data QatliA collects, why, who it is shared with and how to exercise your rights.',
    sections: {
      s1: {
        title: 'Data controller',
        body:
          'QatliA processes the data described here. For any question or request: {email} or WhatsApp at {whatsapp}.\n\n' +
          'We apply Moroccan law no. 09-08 on the protection of personal data and, for users in the European Union, the principles of the GDPR.',
      },
      s2: {
        title: 'The data we collect',
        body:
          '- Account: email address, the name provided by Google if you sign in with it, your chosen language. Your password is handled by our authentication provider and is never stored in plain text.\n' +
          '- Projects: the pieces, dimensions, materials, settings and cutting plans you save.\n' +
          '- Quotes: your company’s details and your customer’s details that you enter in a quote saved on a project.\n' +
          '- Photos of cut lists: sent for analysis when you submit them. When you save the project, a reduced copy of the photo is kept with the saved project so you can see it again.\n' +
          '- Credits and payments: balance, credit history, manual orders (number, pack, payment method, status). For a card payment, Creem confirms the transaction to us; your card details stay with Creem.\n' +
          '- Referrals: the account that invited you and the accounts you invited. Your referrer sees your first name (or your company name, otherwise your masked email), whether you bought and the credits your purchases gave them; never your full email, your phone or the amounts paid.\n' +
          '- Support: the messages you send us by email.\n' +
          '- WhatsApp: your WhatsApp number (or the identifier WhatsApp gives us instead if you hid it behind a username), your profile name, the messages exchanged with our assistant and our team, the cut-list photos you send there and the measurements read from them. When our assistant makes the plan of a photo, it saves a project in your account with a copy of that photo. If you open a cut-list link received on WhatsApp and then create an account, we link that number to your account.\n' +
          '- Technical data: connection logs (IP address, browser) kept by our providers for security. When you are signed in, we also note which accounts are opened in the same browser, using a random identifier, to spot multiple accounts created to get the free credits several times.',
      },
      s3: {
        title: 'Why we use it',
        body:
          '- To provide the service: account, analyses, plans, exports (performance of the contract).\n' +
          '- To process payments and keep our accounts (legal obligation).\n' +
          '- To protect the service against fraud and abuse (legitimate interest).\n' +
          '- To answer your support requests.\n' +
          '- To link your account to your WhatsApp conversation, so we can answer you and follow up on your request (legitimate interest).\n' +
          '- To measure the site’s audience: where visits come from and at which step visitors stop before creating an account, so we can improve our pages (legitimate interest).\n\n' +
          'We do not sell your data, we show no advertising and we do not use your projects to train an AI model.',
      },
      s4: {
        title: 'Our providers',
        body:
          'We use providers that process data on our behalf, only to run the service:\n' +
          '- Supabase: database and authentication;\n' +
          '- our web host: serving the site and running the application;\n' +
          '- OpenRouter, which passes your photos to the AI model that reads them (currently Google Gemini);\n' +
          '- Google: signing in with a Google account, if you choose it;\n' +
          '- Creem: card payments, as authorized reseller;\n' +
          '- WhatsApp and YCloud, our WhatsApp provider, and our email service: conversations with our assistant and with support;\n' +
          '- PostHog, hosted in the European Union: audience measurement for the site. On the public and sign-up pages it also records how the visit unfolds (scrolling, clicks), never what you type into the fields.\n\n' +
          'These providers are located outside Morocco (European Union, United States), so your data is transferred there, under the contractual safeguards they offer.',
      },
      s5: {
        title: 'Cookies and local storage',
        body:
          'QatliA uses the cookies and local storage it needs to work:\n' +
          '- session cookies, to keep you signed in;\n' +
          '- your language, theme and display unit;\n' +
          '- your company details for quotes, kept in your browser only;\n' +
          '- where your first visit came from (for instance a link received on WhatsApp), kept for 30 days and then saved with your account if you sign up;\n' +
          '- the referral code of a link received from a friend, kept for 30 days at most, while you create your account.\n\n' +
          'Once you are signed in, a cookie also keeps a random identifier of your browser, for at most 13 months after your last visit. It is used only to spot multiple accounts opened on the same device, never for advertising.\n\n' +
          'For audience measurement, PostHog keeps a visit identifier in the open tab only (session storage, erased when the tab closes), with no cookie. Once you are signed in, that identifier is linked to your account by its internal id, never by your email.\n\n' +
          'No advertising cookies. The Creem payment page uses its own cookies.',
      },
      s6: {
        title: 'How long we keep it',
        body:
          '- Account, projects and quotes: while your account is open, then deleted within 30 days of its closure.\n' +
          '- Photos: the reduced copy kept with a saved project stays while your account is open, then is deleted with it. A photo analysed without saving a project is not kept.\n' +
          '- Payments and credit history: for the period required by accounting and tax obligations.\n' +
          '- Browser identifier: 13 months after the last visit, or until your account is deleted.\n' +
          '- Support messages: for as long as it takes to handle your request and its follow-up.\n' +
          '- WhatsApp: the link to a plan expires after 24 h. The project our assistant saves for a cut list (measurements, plan and photo) stays in your account like your other projects, and is deleted with it. Your number and your messages are kept while they serve support and follow-up, and deleted on simple request.',
      },
      s7: {
        title: 'Security',
        body:
          'Connections are encrypted (HTTPS). Each account can only access its own data, and sensitive operations (credits, payments) are performed by our servers only. No system is infallible: tell us if you notice a problem.',
      },
      s8: {
        title: 'Your rights',
        body:
          'You can ask to access your data, correct it, delete it, object to a processing or receive a copy of your projects. Your account is deleted on simple request to {email} or on WhatsApp. We answer within 30 days.\n\n' +
          'If you believe your rights are not respected, you can contact the CNDP (Morocco’s data protection authority, cndp.ma) or the data protection authority of your country.',
      },
      s9: {
        title: 'Who the service is for',
        body:
          'QatliA is meant for professionals and adults. It is not intended for anyone under 18.',
      },
      s10: {
        title: 'Changes',
        body:
          'We will update this policy if our practices or providers change. The update date is shown at the top of the page.',
      },
    },
  },
  refund: {
    title: 'Refund Policy',
    summary: 'When and how unused credits are refunded.',
    sections: {
      s1: {
        title: 'The principle',
        body:
          'You have {days} days after a payment to ask for a refund of the purchased credits you have not used yet.\n\n' +
          'The refund is proportional to the unused credits: price paid × unused pack credits ÷ pack credits. If you have used none of the pack’s credits, you are refunded in full.',
      },
      s2: {
        title: 'How used credits are counted',
        body:
          'Credits are used in the order you received them: first the {freeCredits} free sign-up credits, then each purchase, oldest first.\n\n' +
          'Refunded credits are removed from your balance. Refunding a purchase also takes back the referral credits it gave, to you and to your referrer.',
      },
      s3: {
        title: 'What is not refundable',
        body:
          '- credits already used;\n' +
          '- the free sign-up credits;\n' +
          '- referral credits;\n' +
          '- a request made more than {days} days after the payment;\n' +
          '- credits obtained through fraud or in breach of our terms of service.',
      },
      s5: {
        title: 'A credit charged by mistake',
        body:
          'If a credit was charged wrongly (an outage, a double charge), write to us: we give it back, however much time has passed.',
      },
      s6: {
        title: 'Making a request',
        body:
          'Write to us at {email} or on WhatsApp at {whatsapp}, with your account’s email address and the Creem receipt or your order number (QIA-…).\n\n' +
          'We answer within 3 business days. Once the request is accepted:\n' +
          '- card payment: Creem issues the refund to the card you used; how long it takes to show on your account depends on your bank;\n' +
          '- manual payment in dirhams: we refund by bank transfer or through the same method you paid with, within 14 days.\n\n' +
          'Before opening a dispute with your bank, contact us: it is almost always faster.',
      },
    },
  },
};
