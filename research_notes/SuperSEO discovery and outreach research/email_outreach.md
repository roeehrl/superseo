# One-to-one outreach email through a Gmail or Google Workspace mailbox (state as of late 2026)

Research date: 2026-12-25. Each source carries its own page date where the page shows one; "undated" means the page showed no date and was read on 2026-12-25. Third-party (vendor, agency, forum) claims are labelled. Legal questions were out of scope and are not covered.

## 1. Gmail API mechanics: scopes, single-developer use, verification, push, aliases, IMAP/SMTP, Microsoft equivalent

### Takeaway
Sending needs only a sensitive scope (`gmail.send`) and labelling a non-sensitive one (`gmail.labels`), but every scope that reads or modifies mail is restricted, so a public server-side app that reads replies needs restricted-scope verification plus a yearly third-party security assessment (CASA). A single developer on their own account avoids all of it (testing mode with a 7-day token, a "Personal" or Workspace "Internal" app with no expiry), and Microsoft's equivalent (Graph `Mail.Send` + `Mail.ReadWrite`, free publisher verification) has no paid assessment.

### Cited Findings

**Scopes and classification**
- Non-sensitive: `gmail.labels` (view and change labels) and two add-on scopes (`gmail.addons.current.action.compose`, `gmail.addons.current.message.action`). Sensitive: `gmail.send` (send only) and two add-on read scopes (`gmail.addons.current.message.metadata`, `gmail.addons.current.message.readonly`). Restricted: `https://mail.google.com/` (full access incl. permanent delete; also IMAP/SMTP/POP), `gmail.readonly`, `gmail.compose` (drafts + send), `gmail.insert`, `gmail.modify` (read, compose, send, label; no permanent delete), `gmail.metadata` (headers and labels, no bodies), `gmail.settings.basic` (settings, filters), `gmail.settings.sharing` (limited to Workspace service accounts with domain-wide delegation) — [Google, Choose Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) (undated)
- The same page states: "If your public application uses scopes that permit access to certain user data, it must complete a verification process" and "If you store restricted scope data on servers (or transmit), then you must go through a security assessment." — [Google, Choose Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) (undated)
- Google's help centre lists 8 restricted Gmail scopes and notes `https://mail.google.com/` covers IMAP, SMTP and POP3 access — [Google Cloud Help, Restricted scopes](https://support.google.com/cloud/answer/13464325) (©2026, undated)

**What works at once for one developer on their own account**
- External + "Testing" status: limited to up to 100 listed test users; "Authorizations by a test user will expire seven days from the time of consent", including offline refresh tokens; only apps requesting just basic profile scopes escape this — [Google Cloud Help, Manage app audience](https://support.google.com/cloud/answer/15549945) (©2026, undated)
- The OAuth guide says the same: an External project in "Testing" "is issued a refresh token expiring in 7 days" unless only name/email/profile scopes are requested — [Google, Using OAuth 2.0](https://developers.google.com/identity/protocols/oauth2) (undated)
- A "Personal" user type restricts authorization "exclusively to the single Google Account that created the application"; "Personal mode apps do not require OAuth app verification", "are not subject to the OAuth user cap or 7-day test user token expiration" and "do not display the unverified app screen". It is a one-time choice for a new project and cannot be changed to External or Internal later; Workspace accounts "might still require configuration by your organization's administrators" — [Google Cloud Help, Manage app audience](https://support.google.com/cloud/answer/15549945) (©2026, undated)
- "Internal" user type limits authorization to members of the project's Google Cloud/Workspace organization; verification is not required for internal-use apps — [Google Cloud Help, Manage app audience](https://support.google.com/cloud/answer/15549945); [Google, Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) (undated)
- Verification exceptions listed by Google: personal use ("if your app is used by only a few users, all of whom are known personally to you"), development/testing/staging, service-owned data only, internal use only. Domain-wide installation skips brand verification but still needs app verification for sensitive/restricted scopes — [Google, Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) (undated)
- Unverified apps requesting unapproved sensitive or restricted scopes are capped at "100 new users in total"; the cap "applies over the entire lifetime of the project, and it cannot be reset or changed" — [Google Cloud Help, Manage app audience](https://support.google.com/cloud/answer/15549945) (©2026, undated)
- Refresh tokens also die when: the user revokes access; the token is unused for six months; "The user changed passwords and the refresh token contains Gmail scopes"; the account exceeds "100 refresh tokens per Google Account per OAuth 2.0 client ID"; time-based access expires; or a Workspace admin restricts the service — [Google, Using OAuth 2.0](https://developers.google.com/identity/protocols/oauth2) (undated)
- Access tokens last about 1 hour — [Google, IMAP, POP, and SMTP](https://developers.google.com/workspace/gmail/imap/imap-smtp) (undated)

**Verification and security assessment for a public app**
- Sensitive-scope verification (applies to `gmail.send`): brand verification first, verify domains in Search Console, public home page and same-domain privacy policy, per-scope justification, unlisted YouTube demo video showing the consent flow and client ID; "can take up to 10 days to complete"; no security assessment is mentioned for sensitive scopes — [Google, Sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) (undated)
- Restricted-scope verification adds: the app must be a permitted application type, explain why narrower scopes are insufficient, and "if you store or transmit restricted scope data on servers, then you need to complete a security assessment" by a Google-empanelled assessor; verification "can potentially take several weeks"; brand verification "typically takes 2-3 business days"; apps "must be reverified for compliance and complete a security assessment at least every 12 months" after the Letter of Assessment approval date — [Google, Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) (undated)
- Google's help page states it more flatly: "applications requesting access to restricted scopes must undergo an annual security assessment"; it is the final step, started when Google's Trust and Safety team contacts the developer; it uses the App Defense Alliance CASA framework (based on OWASP ASVS); "Applications are assigned to either the AL1 or AL2 assurance level"; "All applications must be revalidated every year"; once at AL2 an app stays at AL2 — [Google Cloud Help, Security Assessment](https://support.google.com/cloud/answer/13465431) (©2026, undated)
- CASA certification "is handled through the Alliance's authorized labs" and is risk-based — [App Defense Alliance, CASA](https://www.appdefensealliance.org/standards/casa) (undated)
- Cost and lead time (third-party, vendor blog by a pentest firm): AL1/AL2 replaced Tier 2/Tier 3 on the ADA levels page updated 27 June 2026; AL0 self-attestation "not currently offered"; Google assigns the level and charges no fee; lab prices as of 13 Dec 2026: TAC Security AL1 $675 or $855 and AL2 $5,400, Eydle AL1 $1,000–$3,000 and AL2 $3,000–$9,000; Google estimates about 6 weeks for restricted verification including assessment; TAC quotes 2–3 weeks (AL1) and 2–4 weeks (AL2) from assessment to letter; reassessment every 12 months is a full retest — [Stingrai blog](https://www.stingrai.io/blog/google-casa-assessment-2026) (updated 2026-12-14)
- Permitted Gmail restricted-scope application types: email clients with a user interface, automatic backup, "applications that enhance the email experience for productivity purposes" (examples: CRM, delayed sending, mail merge, generative AI summaries), and reporting/monitoring. Prohibited: one-time/manual export, and "Applications that use multiple accounts to abuse Google policies" — [Google Workspace API user data and developer policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) (undated)
- The same policy prohibits applications that "distribute spam or unsolicited commercial mail" and permits bulk commercial messaging (such as CRM) only where recipients consented to receive email — [Google Workspace API user data and developer policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) (undated)
- Limited Use rules for sensitive and restricted scope data: use only for the user-facing feature; no selling or ad use; "Do not allow humans to read user data" except with explicit consent, security, compliance or aggregated internal operations; no use "to create, train, or improve a machine learning or artificial intelligence model" beyond a user-specific model; required measures include encryption at rest and in transit, encrypted OAuth tokens and prompt-injection protection — [Google Workspace API user data and developer policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) (undated)

**Push notifications for new mail**
- Create a Cloud Pub/Sub topic and subscription (push webhook or pull), grant publish rights to `gmail-api-push@system.gserviceaccount.com`, then call `users.watch` with the topic and optional label filter; the response returns a `historyId` and expiration. "You must call the watch method at least once every 7 days"; Google recommends once per day. Each notification carries only the email address and a new `historyId`; fetch changes with `users.history.list` from the last stored `historyId`. Maximum one notification per second per user ("The service drops any user notifications exceeding that rate"). Notifications can be delayed or dropped, so Google advises a periodic `history.list` fallback — [Google, Push notifications](https://developers.google.com/workspace/gmail/api/guides/push) (undated)
- Quotas: 1,200,000 quota units per minute per project and 6,000 per minute per user (quotas updated effective 1 May 2026). Costs: `messages.send` 100, `drafts.send` 100, `watch` 100, `messages.get` 20 (60 for full/raw), `threads.get` 40 (120 full), `messages.list` 5, `messages.modify` 5, `labels.create` 5, `history.list` 2. Over-quota returns HTTP 403; use exponential backoff — [Google, Gmail API usage limits](https://developers.google.com/workspace/gmail/api/reference/quota) (undated; notes 2026-05-01 quota update)

**Sending, threading, aliases**
- Send with `messages.send` (direct) or `drafts.send`; the message is an RFC 2822 MIME message, base64url-encoded in `raw`; samples use `gmail.send` for sending and `gmail.compose` for drafts — [Google, Sending email](https://developers.google.com/workspace/gmail/api/guides/sending) (undated)
- To add a message to a thread: "The requested threadId must be specified", the `References` and `In-Reply-To` headers must follow RFC 2822, and "The Subject headers must match"; `threads.get` returns a thread's messages in order — [Google, Managing threads](https://developers.google.com/workspace/gmail/api/guides/threads) (undated)
- Send-as aliases are the `settings.sendAs` resource (create, list, get, update, delete, verify). Aliases needing verification start `pending` until the address owner confirms; external-address aliases "should send mail through a remote SMTP mail submission agent" configured in `smtpMsa`; each alias can carry its own signature; the sample uses `gmail.settings.basic` — [Google, Managing aliases and signatures](https://developers.google.com/workspace/gmail/api/guides/alias_and_signature_settings) (undated)
- In Workspace, aliases, delegated senders and the vacation responder count toward the user's sending limits — [Google Workspace, Gmail sending limits](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) (updated 2026-12-17)

**IMAP and SMTP alternative**
- Servers: `imap.gmail.com:993` (TLS), `smtp.gmail.com:465` (TLS) or `:587` (STARTTLS). All support OAuth 2.0 via SASL XOAUTH2. IMAP sessions last about 24 hours, OAuth sessions about the access-token life (~1 hour). Over SMTP each message can have up to 100 recipients; daily limits are shared across all clients of the account — [Google, IMAP, POP, and SMTP](https://developers.google.com/workspace/gmail/imap/imap-smtp) (undated)
- "The scope for IMAP, POP, and SMTP access is `https://mail.google.com/`" (a restricted scope) — [Google, OAuth 2.0 mechanism (XOAUTH2)](https://developers.google.com/workspace/gmail/imap/xoauth2-protocol) (undated)
- Password-only access ended on 14 March 2025: "CalDAV, CardDAV, IMAP, SMTP, and POP will no longer work with legacy passwords (basic authentication)"; app passwords are the stated exception ("You will no longer use a password for access (with the exception of app passwords)") — [Google Workspace, Transition from less secure apps to OAuth](https://knowledge.workspace.google.com/admin/sync/transition-from-less-secure-apps-to-oauth) (updated 2026-12-17)

**Microsoft mailboxes (brief)**
- Send: `POST /me/sendMail` with `Mail.Send`, available as delegated permission for work/school and personal Microsoft accounts; accepts JSON or base64 MIME; saves to Sent Items; custom internet headers allowed; returns 202 and delivery is subject to Exchange Online limits — [Microsoft Graph, user: sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail) (updated 2026-06-19)
- Read/modify: delegated `Mail.ReadWrite` ("create, read, update, and delete email in user mailboxes"; does not include send) does not require admin consent by default; the application variant does — [Graph Permissions Explorer (third-party mirror of Microsoft data)](https://graphpermissions.merill.net/permission/Mail.ReadWrite.md) (undated)
- New-mail notifications: Graph change-notification subscriptions on Outlook messages last at most 10,080 minutes (under seven days), or 1,440 minutes with resource data; average latency under 1 minute, maximum 3 minutes; HTTPS webhook required — [Microsoft Graph, subscription resource](https://learn.microsoft.com/en-us/graph/api/resources/subscription) (updated 2026-09-17)
- Publisher verification: free ("Microsoft doesn't charge developers for publisher verification"), needs a verified Microsoft AI Cloud Partner Program account and an Entra work/school tenant with a non-onmicrosoft.com publisher domain; can complete "in minutes" once prerequisites are met. Where risk-based step-up consent is enabled, "users can't consent to most newly registered multitenant apps that aren't publisher verified" (apps registered after 8 Nov 2020 requesting more than basic sign-in). Microsoft 365 App Certification is a separate, complementary programme — [Microsoft Entra, Publisher verification overview](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview) (updated 2026-12-05)
- Exchange Online limits: 10,000 recipients per day per mailbox, 30 messages per minute, a tenant external recipient rate limit (TERRL) scaled by licence count with trial tenants capped at 5,000 external recipients per day, and mail from default `onmicrosoft.com` domains limited to 100 external recipients per organization per 24 hours — [Microsoft, Exchange Online limits](https://learn.microsoft.com/en-us/office365/servicedescriptions/exchange-online-service-description/exchange-online-limits) (updated 2026-11-23)
- SMTP AUTH with Basic authentication: unchanged until the end of December 2026 / January 2027 (the post's 22 Dec 2026 edit shows both months), then "disabled by default for existing tenants" (admins can re-enable) and unavailable by default for new tenants, with OAuth the supported method; final removal date to be announced in the second half of 2027 — [Microsoft Exchange Team blog](https://techcommunity.microsoft.com/blog/exchange/updated-exchange-online-smtp-auth-basic-authentication-deprecation-timeline/4489835) (published 2026-01-27, updated 2026-12-24)

### Inferences
- The minimum useful scope set for this platform is `gmail.send` (send approved messages) + `gmail.modify` or `gmail.readonly` (read replies, thread state) + `gmail.labels` (label threads). `gmail.modify` alone covers send, read and label, so a single restricted scope suffices; there is no non-restricted way to read replies through the API outside Workspace add-on scopes.
- For the single-user testing phase the cleanest setups are: (a) a "Personal" user-type project owned by the outreach mailbox's Google account, or (b) if the mailbox is in a Workspace organization, an "Internal" app in that organization. Both avoid the 7-day re-consent. External + Testing works but forces weekly re-authorization. Publishing an External app to production without verification should remove the 7-day expiry (the expiry text applies only to "Testing") at the cost of the unverified-app warning and the 100-user lifetime cap; this reading is an inference from the two pages' wording, not an explicit statement.
- A self-hosted deployment where each customer creates their own Google Cloud project and OAuth client (Personal or Internal) would let each installation use restricted scopes without the platform itself going through restricted verification or CASA. A multi-tenant cloud service with one shared OAuth client cannot avoid it.
- Budget for a public cloud version: roughly $700–$3,000 per year for an AL1 assessment or $3,000–$9,000 for AL2 (third-party lab prices), 6 or more weeks of lead time, and a full yearly retest. Google decides AL1 vs AL2.
- Google's developer policy bars apps that "distribute spam or unsolicited commercial mail". A cold-outreach product seeking restricted-scope verification should expect scrutiny of this point; positioning as a CRM/productivity tool with human approval of each message, low volume and suppression handling is the fit with the permitted "productivity" application type. Whether Google approves outreach tools in practice was not verified here.
- Because the platform will feed reply text to a language model, three policy items bear on design: no training of general models on mailbox data, restrictions on humans reading user mail, and the explicit requirement for prompt-injection protection.
- An app password with IMAP/SMTP sidesteps OAuth verification entirely for a single self-managed mailbox, but it needs 2-Step Verification, gives full-mailbox access, and Workspace admins can disallow it; it is a fallback, not a product path.
- For Microsoft, the path is lighter: delegated `Mail.Send` + `Mail.ReadWrite` + `offline_access`, publisher verification (free), and a webhook subscription renewed at least every 7 days. Avoid SMTP basic auth given the 2026–2027 retirement.
- Refresh tokens containing Gmail scopes are revoked on password change, so the platform needs a visible "reconnect mailbox" state and must pause sending when a token fails.

### Gaps
- Google's pages do not say whether a "Personal" user-type app can request restricted Gmail scopes without any further restriction; the help page says only that Personal apps need no verification. The OAuth 2.0 developer guide does not mention the Personal type at all. Needs a hands-on check in the Cloud console.
- No official Google price list for CASA exists; all figures are from a vendor blog quoting labs. Search excerpts also surfaced a developer-forum post citing $540 per year for the former Tier 2 through one lab, and vendor guides quoting $15,000–$75,000 for a "legacy" route; the underlying pages were not opened and neither figure was verifiable.
- The alias guide does not state how to select an alias when sending through the API (in practice the `From` header must match a verified send-as address); not confirmed from a primary page.
- Whether a per-mailbox external recipient limit still applies in Exchange Online was not confirmed; only the tenant-level limit (TERRL) was found on the limits page.
- Microsoft Graph permission details came partly from a third-party mirror; the official permissions reference was not read in full.

## 2. Sending limits for consumer Gmail and Google Workspace, and for new accounts

### Takeaway
Consumer Gmail allows about 500 messages or recipients per day; paid Workspace allows 2,000 messages per day per user (3,000 external recipients), and trial Workspace accounts are held to 500 until the domain has paid at least $100. Google publishes no separate "new account" numbers, so safe early volumes come from practice, not from a documented limit.

### Cited Findings
- Consumer Gmail: the limit is reached with "more than 500 recipients in a single email and or more than 500 emails sent in a day"; sending resumes "within 1 to 24 hours". A separate block ("Messages you sent couldn't be delivered") follows when many messages bounce or go to invalid addresses, lifting after about 24 hours — [Gmail Help, Gmail sending limits](https://support.google.com/mail/answer/22839) (©2026, undated)
- Google Workspace per user: 2,000 messages per day (1,500 for mail merge; 500 for trial accounts); 10,000 total recipients per day; 3,000 external recipients per day; 3,000 unique recipients per day of which 2,000 external (500 external for trial accounts); recipients per message 2,000 (max 500 external), 500 via the Gmail API, 100 via SMTP for POP/IMAP users — [Google Workspace, Gmail sending limits](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) (updated 2026-12-17)
- Limits apply over a rolling 24-hour period and can change without notice; exceeding one blocks sending for up to 24 hours while receiving still works — [Google Workspace, Gmail sending limits](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) (updated 2026-12-17)
- Trial limits lift automatically once the domain has cumulatively paid at least $100 USD (domain cost plus $100 if the domain was bought from Google); the increase can take up to 75 days after the threshold is met — [Google Workspace, Gmail sending limits](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) (updated 2026-12-17)
- The IMAP/SMTP guide repeats 2,000/day for paid Workspace and 500/day for trial and personal Gmail, shared "across all clients accessing the account" — [Google, IMAP, POP, and SMTP](https://developers.google.com/workspace/gmail/imap/imap-smtp) (undated)
- Gmail API: "there's a limit of 500 recipients per email message"; the quota page points to the mailbox sending limits for daily caps — [Google, Gmail API usage limits](https://developers.google.com/workspace/gmail/api/reference/quota) (undated)
- Third-party practice (vendor): new domains should start at 5–10 emails per day and increase over 4–6 weeks — [Instantly benchmark report 2026](https://instantly.ai/cold-email-benchmark-report-2026) (updated 2026-01-12)
- Third-party practice (vendor data, 850M+ emails, H1 2026): the typical sender sends 13.9 emails per mailbox per day; the heaviest 10% send 42; the stated safe limit is 50 — [Smartlead, State of Cold Email 2026](https://smartlead.ai/blog/cold-email-benchmarks) (undated; data 2026-01 to 2026-06)
- Third-party (vendor data, 31M emails in 2025): accounts sending 20–49 emails per day had a 5.7% reply rate against a 4.5% average; open rates were highest below 100 emails per account per day — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report, undated)

### Inferences
- The documented limits are far above any sensible one-to-one outreach volume; the binding constraint is reputation, not quota. A working ceiling of about 20–50 outreach messages per mailbox per day matches three independent vendor datasets.
- A brand-new Workspace mailbox should be treated as capped at 500/day for up to roughly two and a half months after the $100 threshold, which is irrelevant at outreach volumes but worth showing in the product as mailbox status.
- The bounce-triggered block on consumer Gmail means unverified address lists can suspend sending for a day even at low volume.

### Gaps
- Google publishes no numeric limits specific to newly created accounts or new domains beyond the trial rules. Reports of lower undocumented thresholds for new accounts could not be verified from a primary source.

## 3. Sender requirements in force in 2026 (Google, Yahoo, Microsoft), bulk rules for one-to-one mail, postmaster tools

### Takeaway
Low-volume one-to-one mail is outside the bulk rules (Google and Microsoft set the line near 5,000 messages a day to consumer mailboxes; Yahoo gives no number) but is still bound by the "all senders" rules: SPF or DKIM, valid DNS, TLS, RFC-compliant messages and a spam-complaint rate under 0.3%. One-click unsubscribe is required only for marketing or promotional mail from bulk senders.

### Cited Findings

**Google (personal Gmail recipients)**
- All senders since 1 February 2024: SPF or DKIM; valid forward and reverse DNS; TLS; spam rate in Postmaster Tools below 0.3%; RFC 5322 formatting; no impersonation of Gmail `From:` headers — [Google, Email sender guidelines](https://support.google.com/a/answer/81126) (©2026, undated)
- Bulk senders: SPF and DKIM and DMARC (policy may be `p=none`); `From:` domain aligned with the SPF or DKIM domain; "Marketing messages and subscribed messages must support one-click unsubscribe" plus a visible body link; spam rate below 0.30% — [Google, Email sender guidelines](https://support.google.com/a/answer/81126) (©2026, undated)
- A bulk sender "sends close to 5,000 messages or more to personal Gmail accounts within a 24-hour period"; messages from the same primary domain (including subdomains) are counted together; "Senders who meet the above criteria at least once are permanently considered bulk senders" — [Google, Email sender guidelines FAQ](https://support.google.com/a/answer/14229414) (©2026, undated)
- "The Email sender guidelines don't apply to messages sent to Google Workspace accounts"; they apply to all senders, including Workspace users, when sending to personal Gmail accounts — [Google, Email sender guidelines FAQ](https://support.google.com/a/answer/14229414) (©2026, undated)
- "One-click unsubscribe is required only for marketing and promotional messages"; it must use RFC 8058 `List-Unsubscribe` headers; requests should be honoured within 48 hours; Gmail does not reject or spam-folder solely for a missing one-click unsubscribe — [Google, Email sender guidelines FAQ](https://support.google.com/a/answer/14229414) (©2026, undated)
- Spam rate: keep user-reported spam "below 0.1%" and never reach 0.3%; bulk senders above 0.3% lose mitigation eligibility until below 0.3% for 7 consecutive days. Since November 2025 "Gmail is ramping up its enforcement on non-compliant traffic" with temporary and permanent rejections — [Google, Email sender guidelines FAQ](https://support.google.com/a/answer/14229414) (©2026, undated)
- Other rules that bear on outreach: DKIM keys of 1024 bits or longer; unauthenticated mail may be rejected with 5.7.26; don't use "Re:" or "Fwd:" unless the message really is a reply or forward; display names should identify the sender; hidden HTML/CSS content can cause spam classification; increase volume gradually and avoid bursts; Google accepts no allowlist requests — [Google, Email sender guidelines](https://support.google.com/a/answer/81126) (©2026, undated)
- Gmail Program Policies: "Don't use Gmail to distribute spam or unsolicited commercial mail"; recipients marking mail as spam lowers future delivery; creating or using multiple accounts to continue prohibited behaviour is circumvention; "Google may disable accounts that are found to be in violation" — [Gmail Program Policies](https://support.google.com/mail/answer/16734397) (updated 2026-10-20)

**Yahoo**
- All senders: "Implement SPF or DKIM at a minimum"; "Keep your spam rate below 0.3%"; valid forward and reverse DNS; RFC 5321/5322 compliance. Bulk senders: both SPF and DKIM; "Publish a valid DMARC policy with at least p=none - DMARC must pass"; aligned `From:`; working list-unsubscribe header for marketing and subscribed messages (RFC 8058 POST highly recommended, mailto acceptable) plus a visible body link; "Honor unsubscribes within 2 days". Enforcement began February 2024 — [Yahoo Sender Hub, Sender Best Practices](https://senders.yahooinc.com/best-practices/) (undated)
- Yahoo defines a bulk sender as one "sending a significant volume of mail" and says "We will not specify a volume threshold"; "one-click unsubscribe is only required for promotional/marketing messages" and "does not apply to transactional messages"; the rules cover "all domains and consumer email brands hosted by Yahoo Mail" — [Yahoo Sender Hub, FAQs](https://senders.yahooinc.com/faqs/) (undated)

**Microsoft (outlook.com, hotmail.com, live.com)**
- Domains sending more than 5,000 emails per day must pass SPF and DKIM and publish DMARC of at least `p=none` aligned with SPF or DKIM; from 5 May 2025 non-compliant high-volume mail goes to Junk, with rejection (`550; 5.7.515 Access denied, sending domain ... does not meet the required authentication level`) at a later date to be announced; recommended hygiene: valid From/Reply-To that accepts replies, working unsubscribe for marketing or bulk mail, list hygiene, accurate subject lines — [Microsoft Defender for Office 365 blog](https://techcommunity.microsoft.com/blog/microsoftdefenderforoffice365blog/strengthening-email-ecosystem-outlook%E2%80%99s-new-requirements-for-high%E2%80%90volume-senders/4399730) (published 2025-04-02, updated 2025-04-30)

**Postmaster tools**
- Google Postmaster Tools v2 (launched 2024) adds a Compliance dashboard tracking adherence to the sender guidelines; Domain and IP Reputation dashboards are being retired; retirement of the legacy web interface is postponed with no date; the v1 API will be retired and developers must migrate to the v2 API — [Gmail Help, Deprecation of the old Postmaster Tools interface](https://support.google.com/mail/answer/16594218) (©2026, undated)
- The compliance dashboard is at `postmaster.google.com/v2/sender_compliance` — [Google, Email sender guidelines FAQ](https://support.google.com/a/answer/14229414) (©2026, undated)
- Yahoo: Sender Hub with a Complaint Feedback Loop; "An active CFL is needed for all DKIM domains"; the spam rate is "calculated in our system based on mail delivered to the inbox" — [Yahoo Sender Hub, Sender Best Practices](https://senders.yahooinc.com/best-practices/) (undated)
- Microsoft: SNDS (IP reputation data) and JMRP (complaint feedback loop) are enrolled through one portal; a third-party report says SNDS moved to a new portal on 8 June 2026, with legacy automated-access URLs deprecated on 22 June 2026 (read through a search excerpt; page not opened) — [Suped blog (third-party)](https://www.suped.com/blog/microsoft-snds-2026-changes-what-senders-need-to-know-before-june-8) (2026)

### Inferences
- A mailbox sending tens of messages a day is not a bulk sender under any of the three programmes, so one-click unsubscribe headers are not required. A plain "tell me and I won't write again" line plus an honoured suppression list satisfies the spirit of the rules; adding `List-Unsubscribe` headers to one-to-one mail would also make it look like bulk mail.
- For a custom Workspace domain the owner should still publish SPF, DKIM (2048-bit) and a DMARC record with reporting. This exceeds the "all senders" minimum but removes the main cause of rejections and is required anyway if the domain ever crosses into bulk.
- Bulk status at Google is per primary domain and permanent, so any marketing sent from the same registered domain (including a subdomain) counts toward the same 5,000 threshold. This is one technical reason to keep outreach and newsletter sending on different registered domains.
- The 0.3% complaint line is unforgiving at small volumes: at 30 messages a day to Gmail users, a single "report spam" click is a 3.3% daily rate. The platform should weigh complaints by count as well as by rate and stop a sequence on any sign of annoyance.
- Google's sender guidelines do not apply to Workspace-hosted recipients, and Microsoft's apply only to consumer domains; business recipients are filtered by their own organization's rules, which are not published.

### Gaps
- Whether Postmaster Tools shows data at very low volumes was not confirmed from a primary page; the retrieved pages state no minimum volume.
- No official Microsoft announcement of the start date for rejections (5.7.515) was found; 2026 reader comments report such errors but are not official.
- Yahoo's FAQ gives no complaint-rate calculation window.

## 4. Deliverability practice in 2026

### Takeaway
What is documented by mailbox providers is thin: authenticate, ramp slowly, keep complaints and bounces low, and do not use API-connected warm-up networks (Google forced vendors to shut them down). Most remaining advice (separate domain, no tracking, plain text, under 50 sends a day per mailbox) is vendor consensus backed by correlational data, not controlled tests.

### Cited Findings

**Dedicated mailbox and separate domain**
- Google advises a consistent `From:` address per message category and not mixing content types — [Google, Email sender guidelines](https://support.google.com/a/answer/81126) (©2026, undated)
- Third-party consensus (deliverability consultancy summary of expert opinion, read through a search excerpt; page not opened): use a separate domain, or at least a subdomain, for prospecting to protect the primary domain's reputation; fully separate domains isolate risk better than subdomains; separate mailboxes on shared infrastructure do not separate IP reputation — [Suped knowledge base](https://www.suped.com/knowledge/email-deliverability/sender-reputation/should-i-use-a-subdomain-or-separate-domain-for-prospecting-outreach-emails-to-protect-my-sender) (undated)
- Third-party data: custom-domain senders had a 5.2% reply rate against 2.5% for freemail addresses; Google Workspace senders averaged 5.9% against just over 4% for Microsoft 365 — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report, 2025 data)
- Third-party data: contacts needed per reply were 90 for Gmail-hosted senders, 120 for Outlook and 179 for custom servers; senders with SPF, DKIM and DMARC needed 108 against 120 without — [Smartlead, State of Cold Email 2026](https://smartlead.ai/blog/cold-email-benchmarks) (data 2026-01 to 2026-06)

**Ramping and warm-up**
- Google: increase volume gradually, avoid sudden spikes, send at a consistent rate, and monitor responses and spam rates — [Google, Email sender guidelines](https://support.google.com/a/answer/81126) (©2026, undated)
- GMass shut down its warm-up system on 31 January 2023 after Google told it in late 2022 to stop or lose Gmail API access; the vendor says Google "now consider it a violation of their terms of service" and "They've made it clear they don't want warmup taking place at all". Its replacement advice: ramp up gradually with small targeted groups, fix SPF/DKIM/DMARC, throttle send speed, use a custom tracking domain, try plain text — [GMass blog (vendor)](https://www.gmass.co/blog/warmup-shutting-down/) (updated 2026-12-01)
- Another vendor reports receiving a notice from Google and disabling warm-up for Gmail accounts while keeping it for Outlook and custom SMTP/IMAP accounts (read through a search excerpt; page not opened) — [Growbots help (vendor)](https://help.growbots.com/en/articles/7907489-we-re-disabling-warm-up-for-gmail-what-now) (undated)
- Google's developer policy prohibits "Applications that use multiple accounts to abuse Google policies" and multi-account use to circumvent spam filters — [Google Workspace API user data and developer policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) (undated)
- Third-party data: warm-up inbox placement is about 99% across every major provider, which the report treats as a health check, not a target — [Smartlead, State of Cold Email 2026](https://smartlead.ai/blog/cold-email-benchmarks) (data 2026-01 to 2026-06)

**Tracking pixels and link tracking**
- Third-party data (correlational): sequences without open or link tracking had a 7.4% reply rate against 4.4% with tracking — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report, 2025 data)
- Open rates are no longer reported by two large vendors: one excludes them because Apple Mail's automatic image loading makes 60–70% opens "largely automatic"; another disabled open tracking for its 2025 campaigns — [Smartlead](https://smartlead.ai/blog/cold-email-benchmarks) (2026); [Belkins](https://belkins.io/blog/cold-email-response-rates) (updated 2026-06-26)
- Third-party view (vendor blogs, read through search excerpts only, pages not opened): a tracking domain on shared vendor infrastructure carries other senders' reputation, and a dedicated custom tracking subdomain is the usual mitigation if click tracking is kept — [Instantly blog (vendor)](https://instantly.ai/blog/email-tracking-and-deliverability-why-tracking-pixels-can-hurt-your-inbox-placement/); [Tomba blog (vendor)](https://tomba.io/blog/does-open-tracking-hurt-cold-email) (undated)

**Plain text versus HTML**
- Third-party data (not a controlled test): HTML cold-email campaigns bounced several times more often than plain text (the post gives both +674% and +652%); the author warns of confounding because plain-text senders may be more careful users. "HTML" here means links, images, formatting, pasted AI-generated formatting and tracking pixels — [Hunter blog (vendor)](https://hunter.io/blog/is-html-harming-your-cold-email-deliverability/) (updated 2026-01-08)
- Hunter's 2026 report found no meaningful effect from images, attachments or emojis on reply rates — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report)

**Bounces and address verification**
- Consumer Gmail blocks sending for about 24 hours when many messages bounce or go to invalid addresses — [Gmail Help, Gmail sending limits](https://support.google.com/mail/answer/22839) (©2026, undated)
- Third-party benchmarks: average bounce rate 3.6% (Hunter, 2025 data); typical 1.54%, "danger line" 2%, worst quartile 3.21% or more (Smartlead, H1 2026); ideal under 2% (Instantly) — [Hunter](https://hunter.io/the-state-of-cold-email); [Smartlead](https://smartlead.ai/blog/cold-email-benchmarks); [Instantly](https://instantly.ai/cold-email-benchmark-report-2026) (updated 2026-01-12)
- Gmail rejection codes: temporary failures use 4.7.x (e.g. 4.7.27 for SPF, 4.7.28 for over-quota) and permanent rejections 5.7.x (e.g. 5.7.26 unauthenticated, 5.7.30 DKIM) — [Google, Email sender guidelines](https://support.google.com/a/answer/81126); [FAQ](https://support.google.com/a/answer/14229414) (©2026, undated)

**Reply detection and suppression**
- Replies arrive in the same Gmail thread when `threadId`, `References`/`In-Reply-To` and Subject match; changes are discovered through push notification plus `history.list` — [Google, Managing threads](https://developers.google.com/workspace/gmail/api/guides/threads); [Push notifications](https://developers.google.com/workspace/gmail/api/guides/push) (undated)
- Automatic replies are marked by the `Auto-Submitted` header: `auto-replied` for "messages sent in direct response to another message by an automatic process" and `auto-generated` for other automatic messages; automatic responders should not answer messages carrying it — [RFC 3834](https://www.rfc-editor.org/rfc/rfc3834) (August 2004)
- Opt-outs: Google expects unsubscribe requests honoured within 48 hours and Yahoo within 2 days (rules written for bulk marketing mail) — [Google FAQ](https://support.google.com/a/answer/14229414); [Yahoo](https://senders.yahooinc.com/best-practices/) (undated)
- Third-party data: sending to 1–2 people per company gave a 5.1% reply rate against 3.5% for 3 or more — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report)

### Inferences
- Recommended baseline for the platform: one dedicated mailbox on a custom domain (a separate registered domain if the studio also sends newsletters or product mail from its main domain), SPF + DKIM + DMARC, no open pixel, no link rewriting, plain-text-style bodies with at most one plain link, 5–10 sends a day rising over 4–6 weeks to a ceiling of 20–50.
- Warm-up pools are both a policy risk for an API-connected app and unnecessary at one-to-one volumes; real conversations and a slow ramp are the warm-up. The product should not integrate or recommend them.
- Without opens, success must be measured by replies, classified replies and outcomes; this fits a platform that already reads replies.
- Bounce handling needs three layers: verify addresses before sending, parse delivery-status messages from `mailer-daemon` and classify 5xx (suppress the address) versus 4xx (retry later) versus policy blocks 5.7.x (pause the mailbox and alert), and stop all sending when the daily bounce share passes about 2%.
- Suppression should be keyed on address and on domain, be global across campaigns, and be written at once on any opt-out wording, hostile reply or hard bounce. Sequences must stop on any human reply.
- A follow-up sent as a genuine reply in the same thread is consistent with Google's "Re:" rule; faking "Re:" on a first message is not.

### Gaps
- No independent, controlled 2025–2026 study isolates the effect of tracking pixels, link tracking or HTML on inbox placement; one vendor study reports no measurable effect and others report harm.
- No rigorous comparison of subdomain versus separate registered domain was found.
- Google has published no statement of its own on warm-up tools; the evidence is vendor accounts of Google's notices (dated late 2022 to early 2023).
- No source was found on how Microsoft or Yahoo treat warm-up traffic.

## 5. Outreach practice and benchmarks for 2025–2026, by recipient type

### Takeaway
Reported reply rates range from under 1% to about 5% for cold outreach at scale and rise to 6–15% for small, well-targeted lists; first messages earn most replies, one or two follow-ups add most of the rest, and short messages under about 80–150 words do best. Each recipient type has its own channel norm: journalists want one short relevant email and at most one follow-up, creators and newsletter writers want terms up front at their business address, maintainers and list curators mostly want contact through the repository, not their inbox.

### Cited Findings

**General benchmarks (all third-party vendor datasets; definitions differ)**
- Instantly (billions of interactions, 1 Jan–18 Dec 2025): average reply rate 3.43%; top quartile 5.5%+; top 10% 10.7%+; 58% of replies come from step 1 and 42% from follow-ups; 4–7 touchpoints spaced 3–4 days apart; best performers write under 80 words with a single call to action; replies peak Tuesday–Wednesday — [Instantly benchmark report 2026](https://instantly.ai/cold-email-benchmark-report-2026) (updated 2026-01-12)
- Hunter (31M emails in 2025): average sequence reply rate 4.5%; by use case sales 3%, marketing 6.2%, digital PR 13%, recruiting 7.5%; sequences to 21–50 recipients 6.2% against 2.4% for 500+; no personalization 3.6% against 5.6% with two custom attributes in the body; manually edited emails 5.2% against 4.4% fully automated; one message 3.3% total reply rate against 6.8% for three messages, and three or more follow-ups show a lower average; unsubscribe rate 1.6% — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report)
- Smartlead (850M+ emails, H1 2026, senders with 500+ emails): median reply rate 0.74%; top 25% 1.43%; top 10% 2.63%; top 5% 3.85%; typical sequence is 3 emails; step 1 reply rate 1.18% falling to 0.33% at step 7; first emails under 50 words 1.47%; day-of-week differences "mostly a myth"; reply rates peak around 7am recipient time — [Smartlead, State of Cold Email 2026](https://smartlead.ai/blog/cold-email-benchmarks) (data 2026-01 to 2026-06)
- Belkins (7,530,489 emails, Jan–Dec 2025, unique human replies over emails sent): average 0.45%; founders/owners 0.57%, C-level 0.42%, VPs 0.32%; companies of 0–10 employees 0.72% against 0.22% for 10,000+; 8am–12pm sends 0.54% — [Belkins study](https://belkins.io/blog/cold-email-response-rates) (updated 2026-06-26)
- BuzzStream (51M+ emails): link-building outreach reply rate 3.59%, digital PR under 1%; 57% of link-building replies arrive within 6 hours and almost 90% within 2 days; "wait 48 hours before your first follow-up" — [BuzzStream study](https://www.buzzstream.com/blog/how-long-to-get-email-replies/) (updated 2025-05-06)

**Journalists and bloggers**
- Muck Rack survey (1,044 journalists, 30 Jan–2 Mar 2026; 897 analysed): 54% seldom or never respond to pitches; 43% seldom and 4% never receive relevant pitches; 88% immediately disregard pitches outside their coverage area, 71% those that are overly promotional, 50% those that look like a mass email, 46% repeated follow-ups, 40% pitches that are too long or unclear; 70% want clear relevance to their beat, 58% interview access, 40% original data or research, 37% high-resolution images, 33% exclusive or embargoed content; 86% say at least some stories began with a pitch — [Muck Rack, State of Journalism 2026 (PDF)](https://media.muckrack.com/documents/State_of_Journalism_2026_1.pdf) (2026-03)
- Muck Rack's eight-year summary: 62% prefer 1:1 email; 69% prefer pitches under 200 words; 78% want pitches before noon; "50% say one follow up is ideal, and 51% say it should come within 3–7 days"; 50% don't care which day. Quoted advice: "Don't pitch widely; pitch selectively, and then widen as needed" — [Muck Rack, State of Journalism 2026 (PDF)](https://media.muckrack.com/documents/State_of_Journalism_2026_1.pdf) (2026-03)
- Pitch volume: 43% of journalists received 1–5 pitches on their last normal work day, 29% 6–10, 14% 11–20 and 14% more than 20 — [Muck Rack, State of Journalism 2026 (PDF)](https://media.muckrack.com/documents/State_of_Journalism_2026_1.pdf) (2026-03)
- Cision (1,899 journalists, 19 markets, Jan–Feb 2026): 72% say fewer than a quarter of pitches are relevant; 66% rely on PR-provided content for story ideas; wanted: original research, expert access, embargoed information — [Cision press release](https://www.cision.com/about/press-releases/2026-press-releases/pr-emerges-as-the-primary-source-for-journalists-in-high-pressure-newsrooms-302770936/) (2026-05-13)
- From the same Cision report: 82% say misalignment with their audience or beat plays a major role in rejecting a pitch; an overflow of ill-suited pitches is the main reason for blocking a sender; 97% prefer email over text, phone or messaging apps — [PR Daily](https://www.prdaily.com/data-experts-and-early-access-what-journalists-want-in-2026/) (2026-05-13)

**Newsletter writers and video creators (third-party practitioner advice; no survey data found)**
- Newsletter writers: check the advertise/sponsor page or ask for a media kit first; write to the sponsorship address, not a scraped personal inbox; name one specific issue and the reader fit; name the format and a price or range; keep the email under 150 words with one clear next step; one follow-up after 5–7 days, one more a week later, then stop — [FirstSales blog (vendor)](https://firstsales.io/blog/creator-newsletter-collab-outreach) (published 2026-07-09, updated 2026-12-24)
- Video creators: first email of about three sentences; reference a specific video or series; state deliverable, timeline, compensation or budget range, usage rights and exclusivity up front; do not script content word for word. Cited creator survey (NeoReach, Creator Impact 2026): 91% of creators say smooth communication is the top factor in working with a brand again and 34% name creative freedom as a gatekeeping criterion — [Viral Nation blog (agency)](https://www.viralnation.com/blog/creator-outreach-emails-that-get-responses) (2026-08-25)

**Open-source maintainers**
- GitHub's Acceptable Use Policies: "You may not use information from the Service (whether scraped, collected through our API, or obtained otherwise) for spamming purposes, including for the purposes of sending unsolicited emails to users" — [GitHub Acceptable Use Policies](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) (undated; localization update 2026-03-11)
- A GitHub employee replying to a 2026 complaint about startups emailing contributors from commit metadata: "This type of behaviour is explicitly against the GitHub terms of service" and "when we catch the accounts doing this we can (and do) take action against those accounts". Developer reactions in the thread ranged from calling it among the worst marketing tactics to accepting a targeted, relevant note about their actual work — [Hacker News thread](https://news.ycombinator.com/item?id=47163885) (early 2026)

**Potential business buyers**
- Decision-maker survey: 65% say cold emails are too pushy or sales-focused, 61% cite lack of relevance, 48% generic messaging; 67% say personalization using public information makes them more likely to reply; open-ended asks are preferred over upfront meeting requests; LinkedIn is the preferred outreach channel for 50.5% against 25% for email; 28% say they never receive valuable cold emails — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report)
- Founders/owners and very small companies reply most (0.57% and 0.72% against a 0.45% average) — [Belkins study](https://belkins.io/blog/cold-email-response-rates) (updated 2026-06-26)

**Directory and list maintainers**
- The largest curated "awesome" list accepts submissions only as pull requests with strict rules: the submitted list must be at least 30 days old, the submitter must review at least 4 other open pull requests, formatting is linted, and "Fully AI-generated pull requests are not accepted" — [sindresorhus/awesome pull request template](https://github.com/sindresorhus/awesome/blob/main/pull_request_template.md) (undated)
- Link and listing outreach (vendor's own campaigns, 16,168 emails, Jan–Sep 2026): 16% email reply rate; 21 personalized emails per published backlink (4.8%); "Only 10% of prospects reply to follow-up emails"; personalized subject lines got 1.6 times more replies — [Adsy press release via Marketing Dive (vendor)](https://www.marketingdive.com/press-release/20261204-21-emails-needed-to-secure-1-backlink-finds-new-study-by-adsy/) (2026-12-08)

### Inferences
- Benchmarks are not comparable across vendors: Belkins counts unique human replies to net-new contacts (0.45%), Smartlead reports medians (0.74%), Instantly and Hunter report averages over engaged users (3.4–4.5%). A fair planning range for small, hand-approved lists is 5–15% replies, with positive replies a fraction of that.
- Suggested defaults by recipient type, derived from the findings above:
  - Journalists and bloggers: one email under 200 words, sent before noon local time, tied to their beat and recent work, offering access, data, images or an exclusive; one follow-up after 3–7 days; then stop. Never mass-send.
  - Newsletter writers: use the sponsorship or advertising address; under 150 words; state format and budget; up to two follow-ups a week apart.
  - Video creators: use the business address on the channel; about three sentences plus terms (deliverable, compensation, timeline, usage); one follow-up.
  - Open-source maintainers: prefer the project's own channels (issue, discussion, pull request, listed contact address); do not harvest commit emails; if emailing a publicly listed contact address, make it a single message about their project with no sequence.
  - Business buyers: 50–80 words, one relevant observation from public information, an open-ended question, 2–3 messages over about two weeks, at most 1–2 people per company.
  - Directory and list maintainers: follow the submission route (form or pull request) and its rules; email only where the maintainer invites it; no follow-up sequence beyond one polite check.
- Sequence design for the platform: default to 2–3 messages, 3–7 days apart, each adding something new; allow per-type caps (journalists 2 total, maintainers 1).
- Lists should stay small (under about 50 per campaign) because every dataset shows reply rates falling with list size.

### Gaps
- No survey of newsletter writers or video creators on unsolicited pitches was found; the advice is from vendor and agency blogs.
- BuzzStream reports digital-PR reply rates under 1% while Hunter reports 13% for sequences tagged digital PR; the populations and definitions differ and the conflict is unresolved.
- Smartlead's reply-timing figures conflict within its own page (64% within one hour and 88.5% within 24 hours in one section, different figures in another).
- No data specific to outreach by small software studios was found.
- Cision's per-item percentages for what journalists want and any follow-up count were not available in the text sources read.

## 6. How recipients and filters react to AI-written email

### Takeaway
Recipients object to email that reads as machine-written more than to AI use itself, and most cannot reliably tell; journalists are the most hostile group, with a small majority opposed to AI-generated pitches. No primary evidence was found that Gmail or other filters classify mail by AI authorship; filters act on reputation, complaints and content patterns.

### Cited Findings
- 69% of US-based decision makers say it bothers them if AI was used to write the email — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report)
- An earlier Hunter survey write-up reports "67% of these decision-makers don't mind receiving AI-generated emails", that "most can't distinguish an AI email from a manually written email" (in a test of 9 emails most identified fewer than 4 correctly), and that 47% of professionals who themselves use generative AI would be less likely to reply if they thought an email was AI-generated. Signals read as AI: formulaic structure, compound adjectives, equal-length sentences, generic content — [Hunter blog (vendor)](https://hunter.io/blog/the-cold-email-confidence-gap-why-senders-fear-ai-more-than-decision-makers) (updated 2025-11-24)
- Journalists: 53% oppose AI-generated pitches or press releases "due to concerns around accuracy and personalization", down from 56% the year before — [Cision press release](https://www.cision.com/about/press-releases/2026-press-releases/pr-emerges-as-the-primary-source-for-journalists-in-high-pressure-newsrooms-302770936/) (2026-05-13); [PR Daily](https://www.prdaily.com/data-experts-and-early-access-what-journalists-want-in-2026/) (2026-05-13)
- 82% of journalists use at least one AI tool themselves; a quoted journalist comment in the same report: "I can tell if you use AI." — [Muck Rack, State of Journalism 2026 (PDF)](https://media.muckrack.com/documents/State_of_Journalism_2026_1.pdf) (2026-03)
- A major open-source list refuses fully AI-generated submissions: "Fully AI-generated pull requests are not accepted" — [sindresorhus/awesome pull request template](https://github.com/sindresorhus/awesome/blob/main/pull_request_template.md) (undated)
- Vendor test (12,000 prospects, one audience and offer, unequal groups, no significance testing): unedited AI-only emails 4.1% reply rate and 1.4% positive; human-only 10.4% and 4.2%; AI research plus human writing 14.7% and 7.3%. "Spam flag" rates (7.8% AI-only, about 3% for the others) came from the vendor's content checker, not from inbox placement — [Saleshandy blog (vendor)](https://www.saleshandy.com/blog/ai-vs-human-cold-emails/) (updated 2026-06-20)
- Manually edited emails got a 5.2% reply rate against 4.4% for fully automated ones — [Hunter, State of Email Outreach 2026](https://hunter.io/the-state-of-cold-email) (2026 report)
- Elite cold-email teams use AI agents for about 80% of research and sequencing work — [Instantly benchmark report 2026](https://instantly.ai/cold-email-benchmark-report-2026) (updated 2026-01-12)
- Google's guidelines list what Gmail penalizes: misleading subjects and display names, hidden HTML/CSS content, user spam reports, authentication failures; AI authorship is not mentioned — [Google, Email sender guidelines](https://support.google.com/a/answer/81126) (©2026, undated)

### Inferences
- The effective risk is a message that reads as templated and irrelevant, which triggers deletion and spam reports; those reports are what filters act on. AI-drafted text that a person has edited and approved, grounded in specific facts about the recipient, is the best-supported approach in the available data.
- The platform's human-approval step is a deliverability feature as well as a quality one. Drafts should avoid the cited tells (uniform sentence rhythm, stacked adjectives, generic praise, pasted rich formatting) and each draft should cite the concrete fact it relies on so the approver can check it.
- For journalists, and for maintainers and curators who state a no-AI policy, the product should surface that preference and require a human rewrite or a contribution through the stated channel.
- Hunter's two figures (69% bothered, 67% don't mind) come from different surveys and question wordings; treat sentiment toward AI use as mixed and unstable.

### Gaps
- No Google, Yahoo or Microsoft statement was found on whether spam filters detect or weigh AI-generated text. Secondary coverage refers to Google's RETVec text model and general "AI-based defenses", neither of which concerns authorship.
- No independent or peer-reviewed study of AI-written outreach email was found; the vendor studies have clear conflicts of interest and weak controls. One often-cited 100,000-email analysis (Digital Applied, April 2026) returned HTTP 410 and could not be checked.
- Hunter's survey sample sizes and dates were not stated on the pages read.

## 7. Taxonomy for sorting replies and lead stages

### Takeaway
Vendor taxonomies converge on five to nine reply classes built around one rule: every class must map to a distinct next action. A workable scheme separates human replies (interested, question, not now, referral, wrong person, not interested, do not contact) from automated ones (out of office, auto-acknowledgement, bounce types) and drives lead stages from them.

### Cited Findings
- Reply.io's categories: "Interested", "Not interested", "Do not contact", "Not now", "Forwarded", plus custom categories; one category per thread, with "Meeting intent" as a subcategory; out-of-office replies pause the contact and resume after a set number of days (the system cannot read the return date) — [Reply.io documentation](https://how.reply.io/learn/reply-classification.md) (2026-08-03)
- Instantly's five triage buckets and actions: Interested (reply or send a scheduling link within 5 minutes), Objection (sub-typed budget, timing, authority, need), Out-of-office (pause, resume on return date), Unsubscribe (blocklist at once, stop all sends), Wrong person (ask for a referral or reroute) — [Instantly blog (vendor)](https://instantly.ai/blog/ai-prompts-for-sales-reply-triage/) (2026-11-18)
- Automatic replies can be identified by the `Auto-Submitted` header values `auto-replied` and `auto-generated` — [RFC 3834](https://www.rfc-editor.org/rfc/rfc3834) (August 2004)
- Gmail delivery failures come back with temporary 4.7.x and permanent 5.7.x codes; over-quota is 4.7.28 and unauthenticated mail 5.7.26 — [Google, Email sender guidelines](https://support.google.com/a/answer/81126) (©2026, undated)
- Belkins excludes auto-replies and bounce notifications when computing reply rate — [Belkins study](https://belkins.io/blog/cold-email-response-rates) (updated 2026-06-26)
- Friday carries the highest auto-reply volume — [Instantly benchmark report 2026](https://instantly.ai/cold-email-benchmark-report-2026) (updated 2026-01-12)

### Inferences
Proposed reply classes (one primary class per inbound message; each maps to an action). This is a design proposal assembled from the sources above, not an industry standard.

- Human replies
  - Interested: wants to proceed (will cover, will list, wants a trial, wants a call). Action: stop sequence, notify the user at once, draft a reply.
  - Question or request: asks for information, a press kit, a review key, pricing or rates. Action: stop sequence, draft an answer for approval.
  - Conditional or paid offer: will do it for a fee or under terms (sponsorship rates, paid listing). Action: stop sequence, flag for a decision.
  - Not now: timing objection, with or without a date. Action: stop sequence, snooze until the date or a default interval.
  - Referral or forwarded: names or copies in another person. Action: create a new lead linked to the old one; close the original.
  - Wrong person: not their area, no referral. Action: close; optionally re-research the right contact.
  - Not interested: polite decline. Action: close as lost; do not contact again for this campaign.
  - Do not contact: any opt-out wording. Action: add address (and domain if asked) to the global suppression list at once.
  - Hostile or complaint: anger or a spam accusation. Action: suppress, alert the user, count toward a mailbox health signal.
  - Already done: says the product is already covered or listed. Action: verify, then mark won or closed.
- Automated replies
  - Out of office: with return date if parsable. Action: pause, resume after the date.
  - Auto-acknowledgement: ticket or "we received your message". Action: no state change; keep waiting.
  - Left company or address changed: Action: suppress the old address; create a lead for any new contact given.
  - Hard bounce (5xx, unknown user or domain): suppress the address; count toward bounce rate.
  - Soft bounce (4xx, mailbox full, temporary): retry later with a cap.
  - Policy block (5.7.x, spam or authentication rejection): pause the mailbox; alert.
  - Challenge or verification request: route to the user.
- Unclassified: low-confidence results go to human review.

Proposed lead stages: discovered → researched and qualified → contact verified → draft ready → approved → scheduled → sent (step n) → awaiting reply → replied (with reply class) → in conversation → won (with outcome type: coverage, listing, link, review, sponsorship booked, trial or sale) or closed (no response after the sequence, declined, wrong person) → snoozed (not now, until a date) → suppressed (opt-out, hard bounce, complaint). Suppression is terminal and global; snooze and closed are per campaign.

- Classification should use headers first (`Auto-Submitted`, sender `mailer-daemon`, status codes) and language-model reading second, and should store confidence so that low-confidence opt-outs are still treated as opt-outs.

### Gaps
- No vendor-neutral or standards-body taxonomy for outreach replies exists in the sources found; all are product conventions built for sales.
- No published taxonomy covers media, creator or maintainer outreach outcomes (for example "will cover" or "send a pull request instead"); the classes above for those cases are this note's own proposal.
- Accuracy figures for automated reply classification were not found in a verifiable source.

## 8. Verification: "Google requires a security review of any public app that reads mail through the Gmail API"

### Takeaway
Verdict: **Partly**. Any public app that requests a restricted Gmail scope must pass Google's restricted-scope verification, and reading mail through the API needs a restricted scope; the third-party security assessment (CASA) is required when the app stores or transmits that data on or through servers, and several non-public setups are exempt altogether.

### Cited Findings
- Scopes that trigger restricted-scope verification: `https://mail.google.com/`, `gmail.readonly`, `gmail.compose`, `gmail.insert`, `gmail.modify`, `gmail.metadata`, `gmail.settings.basic`, `gmail.settings.sharing`. Not restricted: `gmail.send` (sensitive), `gmail.labels` (non-sensitive), and the Workspace add-on scopes (`gmail.addons.current.message.readonly` and `.metadata` are sensitive; `gmail.addons.current.message.action` and `gmail.addons.current.action.compose` are non-sensitive) — [Google, Choose Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) (undated; read 2026-12-25)
- Condition for the security assessment: "If you store restricted scope data on servers (or transmit), then you must go through a security assessment." — [Google, Choose Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) (undated; read 2026-12-25)
- Same condition on the verification page: apps that access restricted data "from or through a server" need an assessment by a Google-empanelled assessor, renewed at least every 12 months — [Google, Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) (undated; read 2026-12-25)
- The help centre words it without the server condition: "applications requesting access to restricted scopes must undergo an annual security assessment", assigned to assurance level AL1 or AL2 — [Google Cloud Help, Security Assessment](https://support.google.com/cloud/answer/13465431) (©2026; read 2026-12-25)
- Exempt from verification: personal use (the developer alone or "a few users, all of whom are known personally to you"), development/testing/staging, internal use within one Workspace or Cloud Identity organization, and service accounts accessing only their own data — [Google, Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) (undated; read 2026-12-25)
- What a single-user testing setup can do without it: with user type External and status Testing, up to 100 listed test users can grant any scope, including restricted ones, but "Authorizations by a test user will expire seven days from the time of consent"; with user type Personal, only the creating account can authorize, and the app needs no verification, has no user cap, no 7-day expiry and no unverified-app screen — [Google Cloud Help, Manage app audience](https://support.google.com/cloud/answer/15549945) (©2026; read 2026-12-25)
- An unverified app in production shows the unverified-app screen and is limited to 100 new users over the project's lifetime — [Google Cloud Help, Manage app audience](https://support.google.com/cloud/answer/15549945) (©2026; read 2026-12-25)

### Inferences
- The claim is accurate for the case that matters here: a public, server-side platform that reads replies with `gmail.readonly` or `gmail.modify` needs restricted-scope verification and a yearly CASA assessment. It overstates in two ways: an app that keeps restricted data only on the user's device needs verification but, by the developer documentation, not the assessment; and mail can be read through sensitive add-on scopes inside a Workspace add-on without restricted verification.
- A send-only public app (`gmail.send` + `gmail.labels`) needs only sensitive-scope verification (up to about 10 days, no assessment) but cannot see replies.
- During single-user testing nothing is blocked: all Gmail scopes work in Testing, Personal or Internal mode. The only operational cost in External + Testing is re-consent every 7 days.

### Gaps
- Google's two page families differ on whether every restricted-scope app needs the assessment (help centre) or only those that store or transmit data via servers (developer docs); Google's reviewers decide in practice.
- The pages read carry no last-updated dates; wording was captured on 2026-12-25.
- Whether the Personal user type permits restricted Gmail scopes without further conditions is not stated explicitly.
